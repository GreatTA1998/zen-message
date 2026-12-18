import { useContext, useEffect, useRef, useState } from 'react';
import { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { web } from './chatTheme';
import { KEYBOARD_SHIFT_TIMING } from './keyboardTiming';
import { keyboardShiftConfig } from './useKeyboardInset';
import { ThreadAnchor, holdAt, nextHold, plan } from './threadAnchor';

/**
 * Applies the plan when the watched root cell's height changes: one scroll, or one eased shift of the list drawn back and released to 0.
 * Cells report their height from a layout effect, after the commit and before it is mounted on screen, so the correction is issued (scroll)
 * or committed (state update inside the layout effect, flushed by React before paint) before the next frame and mounted right after the
 * layout change. On web the bottom shift is written to the DOM directly and released by Reanimated. On native a Reanimated shared value
 * written from JS reaches the views only on a later frame, so the bottom shift is drawn from React state (hold) and released to 0 frame by
 * frame with the keyboard-shift timing and easing.
 */
export function useThreadAnchor(openRoot) {
  const list = useRef(null), inners = useRef(new Map()), offset = useRef(0), heights = useRef(new Map()), watched = useRef(null), shift = useSharedValue(0);
  const [geom, setGeom] = useState({ tops: new Map(), offset: 0 });
  const geomRef = useRef(geom); geomRef.current = geom;
  const update = (patch) => setGeom((g) => ({ ...g, ...(typeof patch === 'function' ? patch(g) : patch) }));
  const [hold, setHold] = useState(0), held = useRef(0), release = useRef(null);
  if (openRoot != null) watched.current = openRoot;
  const drawHold = (value) => { held.current = value; setHold(value); };
  const releaseHold = () => {
    cancelAnimationFrame(release.current);
    const from = held.current, start = performance.now(), duration = KEYBOARD_SHIFT_TIMING.duration;
    const step = (now) => {
      drawHold(holdAt(from, now - start, duration));
      if (now - start < duration) release.current = requestAnimationFrame(step);
    };
    release.current = requestAnimationFrame(step);
  };
  useEffect(() => () => cancelAnimationFrame(release.current), []);
  const onCellLayout = (id, measured) => {
    const height = Math.round(measured), prev = heights.current.get(id);
    heights.current.set(id, height);
    if (id !== watched.current || prev == null || prev === height) return;
    const delta = height - prev, { scroll, animate } = plan(offset.current, delta);
    if (scroll) {
      const next = Math.max(0, offset.current + scroll);
      list.current?.scrollToOffset({ offset: next, animated: false });
      offset.current = next;
      update({ offset: next });
    }
    if (animate && web) { shift.value = shift.value + delta; for (const n of inners.current.values()) n?.style?.setProperty('transform', 'translateY(' + shift.value + 'px)'); shift.value = withTiming(0, keyboardShiftConfig()); }
    if (animate && !web) { drawHold(nextHold(held.current, delta)); releaseHold(); }
    if (openRoot == null) watched.current = null;
  };
  const onScroll = (e) => { offset.current = e.nativeEvent.contentOffset.y; update({ offset: offset.current }); };
  const onCellTop = (id, top) => { if (id === openRoot && geomRef.current.tops.get(id) !== top) update((g) => ({ tops: new Map(g.tops).set(id, top) })); };
  // Layout room below the open root cell, independent of the scroll offset (see keyboardShift).
  const room = openRoot == null ? null : geom.tops.get(openRoot) ?? null;
  const shiftStyle = useAnimatedStyle(() => ({ transform: [{ translateY: shift.value }] }));
  const innerRef = (id) => (node) => { if (node) inners.current.set(id, node); else inners.current.delete(id); };
  return { list, innerRef, onScroll, room, anchor: { root: openRoot, onCellLayout, onCellTop, shiftStyle, holdStyle: web ? null : { transform: [{ translateY: hold }] }, innerRef } };
}

/** onLayout for a list cell: reports its height to the anchor, after the list's own cell onLayout. */
export function useCellLayout(id) {
  const anchor = useContext(ThreadAnchor);
  return anchor ? (e) => anchor.onCellLayout(id, e.nativeEvent.layout.height) : undefined;
}

/** Eased shift of the list content while a bottom-anchored thread open/close animates on web (identity otherwise). */
export function useThreadShiftStyle() {
  return useContext(ThreadAnchor)?.shiftStyle;
}

/** Native counterpart of the web shift: drawn from React state so it is committed before the first frame of the layout change. */
export function useThreadHoldStyle() {
  return useContext(ThreadAnchor)?.holdStyle;
}

export { ThreadAnchor };

/** Ref for a cell's inner wrapper, so the bottom-anchored shift can be drawn in the same frame as the layout change on web. */
export function useThreadInnerRef(id) {
  const anchor = useContext(ThreadAnchor);
  return anchor?.innerRef(id);
}

/** Reports a cell's layout y (its distance, bottom edge to content bottom edge, in the inverted list) to the anchor. */
export function useCellTop(id) {
  const anchor = useContext(ThreadAnchor);
  return anchor?.onCellTop ? (top) => anchor.onCellTop(id, top) : undefined;
}
