import { useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Animated, Platform, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { PlusIcon } from './OutlineIcons';
import { PersonAvatar } from './contacts';
import { assignContactAvatars } from './defaultAvatarPick';
import { DEFAULT_SLOT_STEP, clampScrollX, edgeScrollStep, reorderIds, siblingShiftForIndex, targetIndexFromLayouts } from './contactOrder';
import { activeContactGeometry, inactiveContactGeometry, contactScrollX } from './contactGeometry.js';
import { tick } from './feedback';
import { starKind } from './notifications/policy';
import { ReplyLaterMarker } from './ReplyLaterMarker';
import { WILL_REPLY_SOON_LABEL } from './data/willReplySoon.js';
import { useFont } from './fontPrefs';
import { normalizeCode } from './people';
import { Redact, starColor, useTheme, tap, web } from './chatTheme';
import { COMPONENT_COLORS, themeTokens } from './themeTokens.js';

const LONG_PRESS_MS = 350;
const DRAG_THRESHOLD = 10;
const STRIP_GAP = 10;

const AVATAR_SIZE = 50;
const ISLAND_PAD_Y = 6; // island padding above the avatar and below the name
const STRIP_GUTTER = 8; // equal gap from the island to the strip's top (below the header) and to the panel's bottom edge
const STRIP_PADDING_Y = ISLAND_PAD_Y + STRIP_GUTTER;
const CAPTION_FONT_SIZE = 11;
const CAPTION_LINE = 14; // caption line box equals the label line height, so no empty space sits above the glyphs
const NAME_GAP = 2; // avatar to name: visible gap, since the caption box starts at the glyphs
const CONTACT_PAD_X = 2;
const CONTACT_MIN_WIDTH = 52;
const BASE_CONTACT_WIDTH = Math.max(CONTACT_MIN_WIDTH, AVATAR_SIZE + 2 * CONTACT_PAD_X);
const WIDTH_DURATION = 180;
const ISLAND_RADIUS = 12;
const ISLAND_INSET_X = 6; // beyond the contact's own 2px horizontal padding
const ISLAND_NAME_PAD_X = 4; // distance from the active name to either side of the island
const INACTIVE_NAME_MARGIN_X = 4; // minimum distance from an inactive name to either edge of its column
const ACTIVE_NAME_EXTENSION_X = ISLAND_INSET_X + CONTACT_PAD_X - ISLAND_NAME_PAD_X;
export const CHAT_HEADER_INSET_X = 12; // shared left and right inset for the header controls and the active contact island
const STRIP_PADDING_X = CHAT_HEADER_INSET_X + ISLAND_INSET_X;
const SELECTED_UNREAD = { top: -5, right: -5 };
const SELECTED_STAR = { bottom: -3, right: -4 };

/** One island behind the active avatar and name, in the same color as incoming messages. */
function ContactIsland({ id, styles }) {
  return (
    <View testID={id ? 'contact-indicator-' + id : undefined} pointerEvents="none"
      importantForAccessibility="no-hide-descendants" accessibilityElementsHidden aria-hidden
      style={styles.contactIsland} />
  );
}

/** Shared caption so every contact, including the add button, has the same label geometry. */
function ContactCaption({ name, active, styles, scale, fits = false, animatedWidth = null, geometry = null, inactiveGeometry = null }) {
  const inactive = !active && inactiveGeometry;
  const CaptionView = animatedWidth ? Animated.View : View;
  const widthStyle = useMemo(() => animatedWidth ? {
    alignSelf: 'center',
    marginHorizontal: 0,
    width: animatedWidth.interpolate({
      inputRange: [0, 1000],
      outputRange: [2 * ACTIVE_NAME_EXTENSION_X - 2 * CONTACT_PAD_X, 1000 + 2 * ACTIVE_NAME_EXTENSION_X - 2 * CONTACT_PAD_X],
    }),
  } : null, [animatedWidth]);
  const labelTruncated = inactive ? inactiveGeometry.truncated : !fits;
  return (
    <CaptionView style={[styles.contactLabelBox, active && styles.contactLabelBoxOn, widthStyle,
      inactive ? { alignSelf: 'center', width: inactiveGeometry.labelWidth, marginHorizontal: 0 } : null, { marginTop: NAME_GAP, height: CAPTION_LINE * scale }]}>
      <Text numberOfLines={1} ellipsizeMode={(active || inactive) && !labelTruncated ? 'clip' : 'tail'} style={[
        styles.contactLabel, !active && styles.contactLabelOff, active && styles.contactLabelOn,
        active && geometry ? {
          width: geometry.width + 2 * (ISLAND_INSET_X - ISLAND_NAME_PAD_X),
          maxWidth: geometry.width + 2 * (ISLAND_INSET_X - ISLAND_NAME_PAD_X),
          flexShrink: 0,
        } : null,
        inactive ? {
          width: inactiveGeometry.labelWidth,
          maxWidth: inactiveGeometry.labelWidth,
          flexShrink: 0,
        } : null,
      ]}>{name}</Text>
    </CaptionView>
  );
}

/** Measure an unconstrained name in the same font in which it is displayed. */
function MeasuredName({ name, active, styles, onMeasure }) {
  return (
    <Text numberOfLines={1}
      style={[styles.contactLabel, active ? styles.contactLabelOn : styles.contactLabelOff, styles.measuredName]}
      onLayout={(e) => {
        const w = e.nativeEvent?.layout?.width;
        if (Number.isFinite(w) && w > 0) onMeasure(w);
      }}>
      {name}
    </Text>
  );
}

/** Absolute badges on opposite corners of the avatar; they never affect the contact's measured size. */
function ContactAvatar({ item, id, unreadCount, pending, avatarIndex, star, on, styles, ink, paper, mode }) {
  return (
    <View style={styles.contactAvatar}>
      {unreadCount ? <View testID={'unread-' + item.id} style={[styles.unreadBadge, { backgroundColor: ink }, on && styles.selectedUnreadBadge]} importantForAccessibility="no"><Text style={[styles.unreadText, { color: paper }]}>{unreadCount > 99 ? '99+' : unreadCount}</Text></View> : null}
      <PersonAvatar id={id} name={item.firstName} uri={item.avatar} avatarIndex={avatarIndex} size={AVATAR_SIZE} dashed={pending} style={unreadCount ? styles.avatarHalo : null} />
      {star ? <View testID={'notify-star-' + item.id} pointerEvents="none" style={[styles.contactStar, on && styles.selectedStar, on && styles.contactStarActive]} importantForAccessibility="no"><MaterialCommunityIcons name="star" size={12} color={on ? themeTokens(mode).badge.activeStar : starColor(mode)} /></View> : null}
      {item.replyLater === true ? (
        <ReplyLaterMarker id={id} mode={mode} avatarSize={AVATAR_SIZE}
          ringColor={on ? themeTokens(mode).badge.activeBg : themeTokens(mode).badge.bg}
          dotColor={on ? themeTokens(mode).badge.activeReply : themeTokens(mode).badge.reply} />
      ) : null}
    </View>
  );
}

function ContactSlot({
  item, id, index, selected, on, pending, override, star, hint, name, unreadCount, avatarIndex,
  isDragged, shift, dragDx, dragScale, styles, ink, paper, mode, fontScale,
  onLayout, cellRef, onPress, onLongPress, onPointerDown,
  geometry, inactiveGeometry,
}) {
  const inactiveWidth = inactiveGeometry.width;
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

  // Keep JS-driven width animation separate from the outer slot's native drag transforms.
  const activeWidth = on && geometry ? geometry.width : null;
  const widthAnim = useRef(null);
  if (!widthAnim.current) widthAnim.current = new Animated.Value(activeWidth ?? inactiveWidth ?? BASE_CONTACT_WIDTH);
  const width = widthAnim.current;
  const [retainingWidth, setRetainingWidth] = useState(false);
  const sizing = useRef({ initialized: false, controlled: false, inactiveWidth });
  sizing.current.inactiveWidth = inactiveWidth;

  useLayoutEffect(() => {
    const state = sizing.current;
    let animation;
    let cancelled = false;
    if (on) {
      if (activeWidth == null) return undefined;
      const animate = state.initialized;
      state.initialized = true;
      state.controlled = true;
      setRetainingWidth(true);
      if (animate) {
        animation = Animated.timing(width, { toValue: activeWidth, duration: WIDTH_DURATION, useNativeDriver: false });
        animation.start();
      } else {
        width.setValue(activeWidth);
      }
    } else {
      state.initialized = true;
      if (!state.controlled) return undefined;
      animation = Animated.timing(width, {
        toValue: state.inactiveWidth ?? BASE_CONTACT_WIDTH,
        duration: WIDTH_DURATION,
        useNativeDriver: false,
      });
      animation.start(({ finished } = {}) => {
        if (finished && !cancelled) {
          state.controlled = false;
          setRetainingWidth(false);
        }
      });
    }
    return () => {
      cancelled = true;
      animation?.stop?.();
    };
  }, [on, activeWidth, width]);

  const animStyle = isDragged
    ? { zIndex: 10, opacity: 0.94, transform: [{ translateX: dragDx }, { scale: dragScale }] }
    : { zIndex: on ? 1 : 0, transform: [{ translateX: shiftAnim }] };

  return (
    <Animated.View
      onLayout={onLayout}
      style={[styles.slot, animStyle]}
      {...(web ? { onPointerDown } : null)}
    >
      <Animated.View
        style={[styles.slot, activeWidth != null || retainingWidth ? { width } : (!on ? { width: inactiveWidth } : null)]}
        onLayout={(e) => {
          const w = e.nativeEvent?.layout?.width;
          if (!on && !sizing.current.controlled && Number.isFinite(w) && w > 0) {
            width.setValue(w);
          }
        }}
      >
      <Pressable
        ref={cellRef}
        testID={`contact-${item.id}`}
        accessibilityRole="button"
        accessibilityLabel={[name, override && 'getting all notifications', item.replyLater === true && WILL_REPLY_SOON_LABEL].filter(Boolean).join(', ')}
        accessibilityHint={hint}
        accessibilityState={{ selected }}
        delayLongPress={LONG_PRESS_MS}
        onPress={onPress}
        onLongPress={onLongPress}
        style={tap([styles.contact, web && styles.noSelect])}
      >
        {on ? <ContactIsland id={item.id} styles={styles} /> : null}
        <ContactAvatar item={item} id={id} unreadCount={unreadCount} pending={pending} avatarIndex={avatarIndex} star={star} on={on} styles={styles} ink={ink} paper={paper} mode={mode} />
        <ContactCaption name={name} active={on} styles={styles} scale={fontScale} fits={!!geometry && !geometry.truncated} animatedWidth={activeWidth != null ? width : null} geometry={geometry} inactiveGeometry={inactiveGeometry} />
      </Pressable>
      </Animated.View>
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
  const { width: screenWidth, fontScale: systemFontScale } = useWindowDimensions();
  const [textWidths, setTextWidths] = useState({});
  const [naturalWidths, setNaturalWidths] = useState({});
  const [stripViewport, setStripViewport] = useState(0);
  const revealedKey = useRef(null);
  const revealTimer = useRef(null);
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

  const entries = contacts.map((item) => {
    const id = normalizeCode(item.id);
    const on = panel !== 'add' && panel !== 'group' && id === selectedContactId;
    const name = redact ? '••' : item.firstName || item.id;
    const key = JSON.stringify([String(name), fontScale, systemFontScale]);
    const inactiveKey = JSON.stringify([String(name), fontScale, systemFontScale, 'inactive']);
    const textWidth = textWidths[key];
    const inactiveTextWidth = textWidths[inactiveKey];
    const geometry = Number.isFinite(textWidth)
      ? activeContactGeometry({ textWidth, screenWidth, baseWidth: BASE_CONTACT_WIDTH, islandInsetX: ISLAND_INSET_X, namePadX: ISLAND_NAME_PAD_X })
      : null;
    const inactiveGeometry = inactiveContactGeometry({
      textWidth: Number.isFinite(inactiveTextWidth) ? inactiveTextWidth : 0,
      screenWidth, baseWidth: BASE_CONTACT_WIDTH, gap: STRIP_GAP, namePadX: INACTIVE_NAME_MARGIN_X,
    });
    return { item, id, on, name, key, inactiveKey, geometry, inactiveGeometry };
  });
  const measuredNames = [...new Map(entries.map((entry) => [entry.key, entry])).values()];
  const measurementWidth = Math.max(
    screenWidth,
    ...measuredNames.map((entry) => (String(entry.name).length + 1) * CAPTION_FONT_SIZE * fontScale * Math.max(1, systemFontScale || 1) * 4),
  );
  const recordNaturalWidth = (key, w) => {
    if (!Number.isFinite(w) || w <= 0) return;
    setNaturalWidths((prev) => prev[key] === w ? prev : { ...prev, [key]: w });
  };

  // Compute final positions rather than intermediate animation frames.
  let contentX = STRIP_PADDING_X;
  let geometryReady = true;
  let reveal = null;
  for (const entry of entries) {
    const inactiveReady = Number.isFinite(textWidths[entry.inactiveKey]);
    const width = entry.on ? entry.geometry?.width : (inactiveReady ? entry.inactiveGeometry.width : undefined);
    if (!Number.isFinite(width)) geometryReady = false;
    const resolved = width ?? BASE_CONTACT_WIDTH;
    if (entry.on) reveal = { x: contentX, width: resolved };
    contentX += resolved + STRIP_GAP;
  }
  const addWidth = naturalWidths.add;
  if (!Number.isFinite(addWidth)) geometryReady = false;
  if (panel === 'add' || panel === 'group') reveal = { x: contentX, width: addWidth ?? BASE_CONTACT_WIDTH };
  const finalContentWidth = contentX + (addWidth ?? BASE_CONTACT_WIDTH) + STRIP_PADDING_X;
  const revealX = reveal?.x;
  const revealWidth = reveal?.width;
  const revealKey = JSON.stringify([selectedContactId, panel, revealX, revealWidth, stripViewport]);

  useEffect(() => {
    if (!geometryReady || !Number.isFinite(revealX) || stripViewport <= 0) return undefined;
    if (revealedKey.current === revealKey) return undefined;
    if (dragRef.current.armed) return undefined;
    const initial = revealedKey.current == null;
    revealedKey.current = revealKey;
    const show = (animated) => {
      if (dragRef.current.armed) return;
      const next = contactScrollX({
        x: revealX, width: revealWidth, scrollX: scrollX.current,
        viewportWidth: stripViewport, contentWidth: finalContentWidth,
        islandInsetX: ISLAND_INSET_X, edgeInsetX: CHAT_HEADER_INSET_X,
      });
      if (Math.abs(next - scrollX.current) > 0.5) {
        scrollRef.current?.scrollTo?.({ x: next, animated });
      }
    };
    show(!initial);
    if (initial) return undefined;
    // Correct a platform clamp if the growing content had not yet reached its final width.
    revealTimer.current = setTimeout(() => {
      revealTimer.current = null;
      show(true);
    }, WIDTH_DURATION + 250);
    return () => {
      if (revealTimer.current != null) clearTimeout(revealTimer.current);
      revealTimer.current = null;
    };
  }, [revealKey, geometryReady]); // eslint-disable-line react-hooks/exhaustive-deps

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
        onScrollBeginDrag={() => {
          if (revealTimer.current != null) clearTimeout(revealTimer.current);
          revealTimer.current = null;
        }}
        onScroll={(e) => {
          // While dragging, the edge-scroll loop owns scrollX (programmatic scrollTo events can lag a frame).
          const x = e.nativeEvent?.contentOffset?.x;
          if (!dragRef.current.armed && Number.isFinite(x)) scrollX.current = x;
        }}
        onLayout={(e) => {
          const w = e.nativeEvent?.layout?.width;
          if (Number.isFinite(w)) {
            viewportWidth.current = w;
            setStripViewport(w);
          }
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
              geometry={entries[index].geometry}
              inactiveGeometry={entries[index].inactiveGeometry}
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
        <Pressable testID="add-person" accessibilityRole="button" accessibilityLabel="new contact" accessibilityState={{ selected: panel === 'add' || panel === 'group' }} onPress={onToggleAdd} onLayout={(e) => recordNaturalWidth('add', e.nativeEvent?.layout?.width)} style={tap([styles.contact])}>
          {panel === 'add' || panel === 'group' ? <ContactIsland styles={styles} /> : null}
          <View style={styles.plus}>
            <PlusIcon size={22} color={ink} />
          </View>
          <ContactCaption name="new" active={panel === 'add' || panel === 'group'} styles={styles} scale={fontScale} />
        </Pressable>
      </ScrollView>
      <View pointerEvents="none" importantForAccessibility="no-hide-descendants" accessibilityElementsHidden aria-hidden
        style={styles.nameMeasurement}>
        <View style={[styles.nameMeasurementContent, { width: Number.isFinite(measurementWidth) ? measurementWidth : screenWidth }]}>
          {measuredNames.flatMap((entry) => [true, false].map((active) => {
            const key = active ? entry.key : entry.inactiveKey;
            return (
              <MeasuredName key={key} name={entry.name} active={active} styles={styles}
                onMeasure={(w) => setTextWidths((prev) => prev[key] === w ? prev : { ...prev, [key]: w })} />
            );
          }))}
        </View>
      </View>
    </View>
  );
}
const makeStyles = ({ ink, paper, tokens: tk }) => StyleSheet.create({
  contacts: { alignItems: 'flex-start', paddingLeft: STRIP_PADDING_X, paddingRight: STRIP_PADDING_X, paddingTop: STRIP_PADDING_Y, paddingBottom: STRIP_PADDING_Y, gap: STRIP_GAP },
  slot: { overflow: 'visible' },
  nameMeasurement: { position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, overflow: 'hidden', opacity: 0 },
  nameMeasurementContent: { position: 'absolute', left: 0, top: 0, alignItems: 'flex-start' },
  measuredName: { alignSelf: 'flex-start', flexShrink: 0 },
  contact: { position: 'relative', alignItems: 'center', justifyContent: 'flex-start', minWidth: CONTACT_MIN_WIDTH, paddingHorizontal: CONTACT_PAD_X },
  noSelect: Platform.OS === 'web' ? { userSelect: 'none' } : {},
  selectedUnreadBadge: { ...SELECTED_UNREAD, zIndex: 2 },
  selectedStar: { ...SELECTED_STAR, zIndex: 2 },
  contactAvatar: { position: 'relative', width: AVATAR_SIZE, height: AVATAR_SIZE, overflow: 'visible' },
  // The island follows the contact width, extending equally on both sides.
  contactIsland: {
    position: 'absolute', top: -ISLAND_PAD_Y, left: -ISLAND_INSET_X, right: -ISLAND_INSET_X,
    bottom: -ISLAND_PAD_Y, borderRadius: ISLAND_RADIUS, borderCurve: 'continuous',
    backgroundColor: tk.island.bg,
  },
  contactStar: { position: 'absolute', zIndex: 1, bottom: -1, right: -2, width: 18, height: 18, borderRadius: 9, backgroundColor: tk.badge.bg, alignItems: 'center', justifyContent: 'center' },
  contactStarActive: { backgroundColor: tk.badge.activeBg },
  unreadBadge: { position: 'absolute', zIndex: 1, top: -3, right: -3, minWidth: 16, height: 16, borderRadius: 8, paddingHorizontal: 3, alignItems: 'center', justifyContent: 'center' }, unreadText: { fontSize: 10, lineHeight: 12, fontWeight: '700' },
  avatarHalo: { shadowColor: COMPONENT_COLORS.avatarHalo, shadowOpacity: 0.5, shadowRadius: 9, shadowOffset: { width: 0, height: 0 } },
  contactLabelBox: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'center', alignSelf: 'stretch', flexShrink: 0, overflow: 'visible' },
  contactLabelBoxOn: { marginHorizontal: -ACTIVE_NAME_EXTENSION_X },
  contactLabel: { color: tk.text.primary, fontSize: CAPTION_FONT_SIZE, lineHeight: CAPTION_LINE, fontWeight: '700', textAlign: 'center', includeFontPadding: false, maxWidth: '100%' }, contactLabelOff: { color: tk.contactNameInactive, fontWeight: '500' }, contactLabelOn: { color: tk.island.text },
  plus: { width: AVATAR_SIZE, height: AVATAR_SIZE, borderRadius: AVATAR_SIZE / 2, backgroundColor: tk.control.bg, alignItems: 'center', justifyContent: 'center' },
});
