import { useContext } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { GlassView, isGlassEffectAPIAvailable, isLiquidGlassAvailable } from 'expo-glass-effect';
import { Redact, useTheme, web } from './chatTheme';
const liquid = Platform.OS === 'ios' && isLiquidGlassAvailable() && isGlassEffectAPIAvailable();
export const hasNativeGlass = liquid;

/** iOS 26 native Liquid Glass (regular, follows Light/Dark); elsewhere a luminous frosted glass surface. */
export function GlassPill({ style, ...props }) {
  const { mode, paper, tokens: tk } = useTheme(), redact = useContext(Redact), composer = props.testID === 'composer-bar';
  if (redact) return <View style={[{ backgroundColor: paper }, style]} {...props} />; // the masked capture must not see live glass blur of the thread beneath
  // Composer adds a milky frosted tint inside UIGlassEffect so scrolling chat text blurs out behind the controls without a native build.
  const composerTint = tk.composer.glass;
  // Light composer sits directly over the message list, tinted white so it stays light over dark messages.
  if (composer && mode === 'light') {
    if (liquid) return <GlassView glassEffectStyle="regular" tintColor={tk.composer.nativeTint} colorScheme={mode} style={[{ backgroundColor: 'transparent', opacity: 1 }, style]} {...props} />;
    if (web) return <View style={[{ backgroundColor: tk.composer.webBlur, boxShadow: tk.composer.shadow, backdropFilter: tk.composer.webFilter, WebkitBackdropFilter: tk.composer.webFilter }, style]} {...props} />;
    // Android and older iOS: 82% white fill.
    return <View style={[{ backgroundColor: tk.composer.glass, boxShadow: tk.composer.shadow }, style]} {...props} />;
  }
  // Dark mode: the top panel is solid black, as in the approved dark mock, instead of native Liquid Glass.
  if (liquid && !(mode === 'dark' && !composer)) return <GlassView glassEffectStyle="regular" tintColor={composer ? composerTint : undefined} style={style} {...props} />;
  if (liquid) return <View style={[{ backgroundColor: tk.panel.bg }, style]} {...props} />;
  const bg = composer ? (web ? tk.composer.glass : tk.composer.nativeGlass) : tk.panel.bg;
  return (
    <View
      style={[
        { backgroundColor: bg, boxShadow: composer ? tk.composer.shadow : tk.panel.shadow },
        web && { backdropFilter: 'blur(24px) saturate(180%)' },
        style,
      ]}
      {...props}
    />
  );
}

const lensFill = { ...StyleSheet.absoluteFill, borderRadius: 999 };

/**
 * Composer zen/defer/live thumb, Podcasts-style: native Liquid Glass on iOS 26, 'regular' (softly frosted) at rest and
 * 'clear' (fully transparent, refracting) while pressed or dragged, animated back to 'regular' on settle.
 * One GlassView stays mounted the whole time (never faded through opacity, which stops UIKit drawing glass).
 * Elsewhere: the plain translucent pill at rest, a lighter, more transparent pill while moving. No outline.
 */
export function GlassLens({ moving = false, mode = 'light', style }) {
  const { tokens: tk } = useTheme(), redact = useContext(Redact);
  if (liquid && !redact) {
    return (
      <GlassView
        pointerEvents="none"
        glassEffectStyle={{ style: moving ? 'clear' : 'regular', animate: true, animationDuration: 0.25 }}
        tintColor={moving ? undefined : tk.intentThumbGlass.tint}
        colorScheme={mode}
        style={[lensFill, { backgroundColor: 'transparent' }, style]}
      />
    );
  }
  return <View pointerEvents="none" style={[lensFill, { backgroundColor: moving ? tk.intentThumbGlass.moving : tk.intentThumb }, style]} />;
}
