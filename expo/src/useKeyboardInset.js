import { useEffect, useState } from 'react';
import { Dimensions, Keyboard, Platform } from 'react-native';
import { Easing, useSharedValue, withTiming } from 'react-native-reanimated';
import { KEYBOARD_EASING_BEZIER, KEYBOARD_SHIFT_TIMING } from './keyboardTiming';
import { keyboardOverlap, webKeyboardOverlap } from './keyboardOverlap';

const kbEasing = Easing.bezier(...KEYBOARD_EASING_BEZIER);
export { keyboardOverlap, keyboardTop, webKeyboardOverlap } from './keyboardOverlap';
export const keyboardShiftConfig = (duration = KEYBOARD_SHIFT_TIMING.duration) => ({ duration, easing: kbEasing });
const eventDuration = (e) => (e?.duration > 0 ? Math.round(e.duration) : KEYBOARD_SHIFT_TIMING.duration);


/** [keyboard overlap px for layout logic, UI-thread shared value eased with iOS keyboard curve, latest event duration ms]. */
export function useKeyboardInset() {
  const [keyboard, setKeyboard] = useState(0), [kbDuration, setKbDuration] = useState(KEYBOARD_SHIFT_TIMING.duration), eased = useSharedValue(0);
  useEffect(() => {
    const apply = (px, duration) => { setKbDuration(duration); setKeyboard(px); eased.value = withTiming(px, keyboardShiftConfig(duration)); };
    if (Platform.OS === 'web') {
      const vv = window.visualViewport, update = () => apply(Math.round(webKeyboardOverlap(window.innerHeight, vv)), 0), each = (m) => ['resize', 'scroll'].forEach((n) => vv?.[m](n, update));
      update(); each('addEventListener');
      return () => each('removeEventListener');
    }
    const ios = Platform.OS === 'ios';
    // Tallest window seen: a window that shrinks for the keyboard (adjustResize) never lowers it, whichever event arrives first.
    let shown = null, restingBottom = Dimensions.get('window').height, duration = KEYBOARD_SHIFT_TIMING.duration;
    const recompute = () => {
      const containerBottom = Dimensions.get('window').height;
      restingBottom = Math.max(restingBottom, containerBottom);
      if (!shown) return apply(0, duration);
      apply(Math.round(keyboardOverlap({ containerBottom, restingBottom, screenY: shown.screenY, height: shown.height })), duration);
    };
    // iOS announces the keyboard before it moves (will*), Android after (did*). Only the event source differs, not the math.
    const subs = [
      Keyboard.addListener(ios ? 'keyboardWillShow' : 'keyboardDidShow', (e) => { shown = e?.endCoordinates ?? { height: 0 }; duration = ios ? eventDuration(e) : KEYBOARD_SHIFT_TIMING.duration; recompute(); }),
      Keyboard.addListener(ios ? 'keyboardWillHide' : 'keyboardDidHide', (e) => { shown = null; duration = ios ? eventDuration(e) : KEYBOARD_SHIFT_TIMING.duration; recompute(); }),
      Dimensions.addEventListener('change', recompute),
    ];
    return () => subs.forEach((s) => s?.remove());
  }, [eased]);
  return [keyboard, eased, kbDuration];
}
