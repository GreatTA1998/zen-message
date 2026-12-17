import { createContext, useContext, useRef } from 'react';
import { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { KEYBOARD_SHIFT_TIMING } from './keyboardTiming';
import { ThreadAnchor, plan } from './threadAnchor';

/** Applies the plan when the watched root cell's height changes: one scroll, or one eased shift of the list drawn back and released to 0. */
export function useThreadAnchor(openRoot) {
  const list = useRef(null), inners = useRef(new Map()), offset = useRef(0), heights = useRef(new Map()), watched = useRef(null), shift = useSharedValue(0);
  if (openRoot != null) watched.current = openRoot;
  const onCellLayout = (id, height) => {
    const prev = heights.current.get(id);
    heights.current.set(id, height);
    if (id !== watched.current || prev == null || prev === height) return;
    const delta = height - prev, { scroll, animate } = plan(offset.current, delta);
    if (scroll) {
      const next = Math.max(0, offset.current + scroll);
      list.current?.scrollToOffset({ offset: next, animated: false });
      offset.current = next;
    }
    if (animate) { shift.value = shift.value + delta; for (const n of inners.current.values()) n?.style?.setProperty('transform', `translateY(${shift.value}px)`); shift.value = withTiming(0, KEYBOARD_SHIFT_TIMING); }
    if (openRoot == null) watched.current = null;
  };
  const onScroll = (e) => { offset.current = e.nativeEvent.contentOffset.y; };
  const shiftStyle = useAnimatedStyle(() => ({ transform: [{ translateY: shift.value }] }));
  const innerRef = (id) => (node) => { if (node) inners.current.set(id, node); else inners.current.delete(id); };
  return { list, innerRef, onScroll, anchor: { root: openRoot, onCellLayout, shiftStyle, innerRef } };
}

/** onLayout for a list cell: reports its height to the anchor, after the list's own cell onLayout. */
export function useCellLayout(id) {
  const anchor = useContext(ThreadAnchor);
  return anchor ? (e) => anchor.onCellLayout(id, e.nativeEvent.layout.height) : undefined;
}

/** Eased shift of the list content while a bottom-anchored thread open/close animates (identity otherwise). */
export function useThreadShiftStyle() {
  return useContext(ThreadAnchor)?.shiftStyle;
}

export { ThreadAnchor };

/** Ref for a cell's inner wrapper, so the bottom-anchored shift can be drawn in the same frame as the layout change on web. */
export function useThreadInnerRef(id) {
  const anchor = useContext(ThreadAnchor);
  return anchor?.innerRef(id);
}
