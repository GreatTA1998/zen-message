import { useEffect, useState } from 'react';
import { Keyboard, Platform } from 'react-native';
import { useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { KEYBOARD_SHIFT_TIMING } from './keyboardTiming';

/** [keyboard overlap px for layout logic, shared value that eases over KEYBOARD_SHIFT_TIMING (not the keyboard's own, longer duration)]. */
export function useKeyboardInset() {
  const [keyboard, setKeyboard] = useState(0), eased = useSharedValue(0), { bottom: safeBottom } = useSafeAreaInsets();
  useEffect(() => {
    const set = (h, duration = KEYBOARD_SHIFT_TIMING.duration) => { const px = Math.max(0, Math.round(Platform.OS === 'web' || !h ? h : h - safeBottom)); setKeyboard(px); eased.value = withTiming(px, { duration }); };
    if (Platform.OS === 'web') {
      const vv = window.visualViewport, update = () => set(vv ? window.innerHeight - vv.height - vv.offsetTop : 0, 0), each = (m) => ['resize', 'scroll'].forEach((n) => vv?.[m](n, update));
      update(); each('addEventListener');
      return () => each('removeEventListener');
    }
    const ios = Platform.OS === 'ios', subs = [Keyboard.addListener(ios ? 'keyboardWillShow' : 'keyboardDidShow', (e) => set(e?.endCoordinates?.height ?? 0)), Keyboard.addListener(ios ? 'keyboardWillHide' : 'keyboardDidHide', () => set(0))];
    return () => subs.forEach((s) => s.remove());
  }, [safeBottom, eased]);
  return [keyboard, eased];
}
