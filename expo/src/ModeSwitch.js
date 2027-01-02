import { useEffect, useMemo, useRef } from 'react';
import { PanResponder, Pressable, StyleSheet, View } from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import Animated, { cancelAnimation, interpolateColor, useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { moon, starColor, tap, useTheme, web } from './chatTheme';
import { INK_PILL_SPRING, clamp, snapSlot } from './inkPill';

import { COMPONENT_COLORS } from './themeTokens.js';
const MODE_SEG_W = 52;

export function dragModePosition(start, dx) {
  return clamp(start + dx / MODE_SEG_W, 0, 1);
}

export function snapMode(position, velocityX = 0) {
  const velocity = Number.isFinite(velocityX) ? (velocityX * 1000) / MODE_SEG_W : 0;
  return snapSlot(position, velocity, 1);
}

function NotifyAllIcon({ mode, position, inactiveColor }) {
  const inactiveFx = useAnimatedStyle(() => ({ opacity: 1 - position.value }));
  const activeFx = useAnimatedStyle(() => ({ opacity: position.value }));
  const gold = starColor(mode);
  return (
    <View>
      <Animated.View style={inactiveFx}>
        <MaterialCommunityIcons name="star-outline" size={24} color={inactiveColor} />
      </Animated.View>
      <Animated.View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[StyleSheet.absoluteFill, activeFx]}>
        <MaterialCommunityIcons name="star" size={24} color={gold} />
      </Animated.View>
    </View>
  );
}

/** Header mode switch: one recessed capsule track with a sliding active pill behind the two mode icons. */
export function ModeSwitch({ focused, onChange }) {
  const { styles, ink, mode, modeIcon, tokens } = useTheme(makeStyles);
  const target = focused ? 0 : 1;
  const position = useSharedValue(target);
  const latest = useRef({ target, onChange });
  latest.current = { target, onChange };
  const drag = useRef({ active: false, start: target, position: target, endedAt: 0 });

  useEffect(() => {
    if (!drag.current.active) position.value = withSpring(target, INK_PILL_SPRING);
  }, [target, position]);

  const pan = useMemo(() => {
    const horizontal = (_, g) => Math.abs(g.dx) > 4 && Math.abs(g.dx) > Math.abs(g.dy);
    const finish = (velocityX, cancelled = false) => {
      if (!drag.current.active) return;
      drag.current.active = false;
      drag.current.endedAt = Date.now();
      const current = latest.current.target;
      const next = cancelled ? current : snapMode(drag.current.position, velocityX);
      const velocity = !cancelled && Number.isFinite(velocityX) ? (velocityX * 1000) / MODE_SEG_W : 0;
      position.value = withSpring(next, { ...INK_PILL_SPRING, velocity });
      if (next !== current) latest.current.onChange();
    };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => false,
      onStartShouldSetPanResponderCapture: () => {
        drag.current.endedAt = 0;
        return false;
      },
      onMoveShouldSetPanResponder: horizontal,
      onMoveShouldSetPanResponderCapture: horizontal,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => {
        cancelAnimation(position);
        const start = position.get();
        drag.current = { active: true, start, position: start, endedAt: 0 };
      },
      onPanResponderMove: (_, g) => {
        const d = drag.current;
        d.position = dragModePosition(d.start, g.dx);
        position.value = d.position;
      },
      onPanResponderRelease: (_, g) => finish(g.vx),
      onPanResponderTerminate: () => finish(0, true),
    });
  }, [position]);

  const thumbFx = useAnimatedStyle(() => ({
    backgroundColor: interpolateColor(position.value, [0, 1], [moon, ink]),
    transform: [{ translateX: position.value * MODE_SEG_W }],
  }));

  return (
    <View testID="mode-switch" style={[styles.seg, web && styles.webSeg]} {...pan.panHandlers}>
      <Animated.View pointerEvents="none" testID="mode-thumb" style={[styles.segThumb, thumbFx]} />
      {['Summary', 'Notified by all'].map((label, i) => {
        const on = focused === !i;
        return (
          <Pressable
            key={label}
            testID={'mode-' + label}
            accessibilityRole="tab"
            accessibilityLabel={label}
            accessibilityState={{ selected: on }}
            onPress={on ? undefined : () => {
              if (web && drag.current.endedAt && Date.now() - drag.current.endedAt < 300) return;
              onChange();
            }}
            hitSlop={4}
            style={tap(styles.disc)}
          >
            {i ? <NotifyAllIcon mode={mode} position={position} inactiveColor={tokens.headerMode.starInactive} /> : <Ionicons name={on ? 'moon' : 'moon-outline'} size={22} color={on ? COMPONENT_COLORS.white : modeIcon} />}
          </Pressable>
        );
      })}
    </View>
  );
}

const makeStyles = ({ ink, mode }) => StyleSheet.create({
  seg: { flexDirection: 'row', padding: 3, borderRadius: 999, backgroundColor: mode === 'dark' ? 'rgba(8,12,20,0.40)' : 'rgba(0,0,0,0.07)', boxShadow: mode === 'dark' ? 'inset 0 1px 3px rgba(0,0,0,0.35)' : 'inset 0 1px 2px rgba(0,0,0,0.08)' },
  webSeg: { userSelect: 'none', touchAction: 'none', cursor: 'pointer' },
  segThumb: { position: 'absolute', top: 3, left: 3, width: MODE_SEG_W, height: 42, borderRadius: 999, boxShadow: '0 2px 8px rgba(0,0,0,0.30)' },
  disc: { width: MODE_SEG_W, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center' },
});
