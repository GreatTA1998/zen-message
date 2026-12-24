import { useEffect, useState } from 'react';
import { Keyboard, Platform } from 'react-native';
import { Easing, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { KEYBOARD_EASING_BEZIER, KEYBOARD_SHIFT_TIMING } from './keyboardTiming';

const kbEasing = Easing.bezier(...KEYBOARD_EASING_BEZIER);
export const keyboardShiftConfig = (duration = KEYBOARD_SHIFT_TIMING.duration) => ({ duration, easing: kbEasing });
const eventDuration = (e) => (e?.duration > 0 ? Math.round(e.duration) : KEYBOARD_SHIFT_TIMING.duration);

/** [keyboard overlap px for layout logic, UI-thread shared value eased with iOS keyboard curve, latest event duration ms]. */
export function useKeyboardInset() {
  const [keyboard, setKeyboard] = useState(0), [kbDuration, setKbDuration] = useState(KEYBOARD_SHIFT_TIMING.duration), eased = useSharedValue(0), { bottom: safeBottom } = useSafeAreaInsets();
  useEffect(() => {
    const set = (h, duration = KEYBOARD_SHIFT_TIMING.duration) => { const px = Math.max(0, Math.round(Platform.OS === 'web' || !h ? h : h - safeBottom)); setKbDuration(duration); setKeyboard(px); eased.value = withTiming(px, keyboardShiftConfig(duration)); };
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
