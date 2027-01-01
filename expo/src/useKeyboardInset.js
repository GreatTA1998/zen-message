import { useEffect, useState } from 'react';
import { Keyboard, Platform } from 'react-native';
import { Easing, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { KEYBOARD_EASING_BEZIER, KEYBOARD_SHIFT_TIMING } from './keyboardTiming';

const kbEasing = Easing.bezier(...KEYBOARD_EASING_BEZIER);
export const keyboardShiftConfig = (duration = KEYBOARD_SHIFT_TIMING.duration) => ({ duration, easing: kbEasing });
const eventDuration = (e) => (e?.duration > 0 ? Math.round(e.duration) : KEYBOARD_SHIFT_TIMING.duration);

/**
 * Keyboard overlap used for layout, from the height the platform reports.
 * iOS reports the full keyboard height from the screen bottom, and the main composer adds the home-indicator inset back through its
 * own bottom offset, so the inset is subtracted here. Android (ReactRootView) already reports ime height minus the navigation bar
 * height, so subtracting the bottom inset again would leave the composer one navigation bar too low, under the keyboard.
 */
export function keyboardOverlap(height, safeBottom, os) {
  const h = Math.max(0, height || 0);
  if (os === 'web' || os === 'android' || !h) return h;
  return Math.max(0, h - safeBottom);
}

/** [keyboard overlap px for layout logic, UI-thread shared value eased with iOS keyboard curve, latest event duration ms]. */
export function useKeyboardInset() {
  const [keyboard, setKeyboard] = useState(0), [kbDuration, setKbDuration] = useState(KEYBOARD_SHIFT_TIMING.duration), eased = useSharedValue(0), { bottom: safeBottom } = useSafeAreaInsets();
  useEffect(() => {
    const set = (h, duration = KEYBOARD_SHIFT_TIMING.duration) => { const px = Math.round(keyboardOverlap(h, safeBottom, Platform.OS)); setKbDuration(duration); setKeyboard(px); eased.value = withTiming(px, keyboardShiftConfig(duration)); };
    if (Platform.OS === 'web') {
      const vv = window.visualViewport, update = () => set(vv ? window.innerHeight - vv.height - vv.offsetTop : 0, 0), each = (m) => ['resize', 'scroll'].forEach((n) => vv?.[m](n, update));
      update(); each('addEventListener');
      return () => each('removeEventListener');
    }
    const ios = Platform.OS === 'ios', subs = [Keyboard.addListener(ios ? 'keyboardWillShow' : 'keyboardDidShow', (e) => set(e?.endCoordinates?.height ?? 0, ios ? eventDuration(e) : KEYBOARD_SHIFT_TIMING.duration)), Keyboard.addListener(ios ? 'keyboardWillHide' : 'keyboardDidHide', (e) => set(0, ios ? eventDuration(e) : KEYBOARD_SHIFT_TIMING.duration))];
    return () => subs.forEach((s) => s.remove());
  }, [safeBottom, eased]);
  return [keyboard, eased, kbDuration];
}
