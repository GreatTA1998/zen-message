import { useContext } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { GlassView, isGlassEffectAPIAvailable, isLiquidGlassAvailable } from 'expo-glass-effect';
import { Redact, useTheme, web } from './chatTheme';
const liquid = Platform.OS === 'ios' && isLiquidGlassAvailable() && isGlassEffectAPIAvailable();
export const hasNativeGlass = liquid;

/** iOS 26 native Liquid Glass (regular); elsewhere a luminous frosted glass surface. The composer is light in both modes. */
export function GlassPill({ style, ...props }) {
  const { mode, paper, tokens: tk } = useTheme(), redact = useContext(Redact), composer = props.testID === 'composer-bar', header = props.testID === 'top-sheet';
  if (redact) return <View style={[{ backgroundColor: paper }, style]} {...props} />; // the masked capture must not see live glass blur of the thread beneath
  // Composer sits directly over the message list, tinted white so it stays light over dark messages.
  if (composer) {
    if (liquid) return <GlassView glassEffectStyle="regular" tintColor={tk.composer.nativeTint} colorScheme={tk.composer.colorScheme} style={[{ backgroundColor: 'transparent', opacity: 1 }, style]} {...props} />;
    if (web) return <View style={[{ backgroundColor: tk.composer.webBlur, boxShadow: tk.composer.shadow, backdropFilter: tk.composer.webFilter, WebkitBackdropFilter: tk.composer.webFilter }, style]} {...props} />;
    // Android and older iOS: 82% white fill.
    return <View style={[{ backgroundColor: tk.composer.glass, boxShadow: tk.composer.shadow }, style]} {...props} />;
  }
  // Dark mode header: dark frosted glass, mirroring the light header, so the night scene runs full-screen behind it.
  if (header && mode === 'dark') {
    if (liquid) return <GlassView glassEffectStyle="regular" tintColor={tk.panel.headerTint} colorScheme={tk.panel.headerScheme} style={[{ backgroundColor: 'transparent', opacity: 1 }, style]} {...props} />;
    if (web) return <View style={[{ backgroundColor: tk.panel.headerGlass, boxShadow: tk.panel.shadow, backdropFilter: 'blur(24px) saturate(180%)', WebkitBackdropFilter: 'blur(24px) saturate(180%)' }, style]} {...props} />;
    // Android and older iOS: dark translucent fill.
    return <View style={[{ backgroundColor: tk.panel.headerGlass, boxShadow: tk.panel.shadow }, style]} {...props} />;
  }
  // Dark mode: other glass panels stay solid black.
  if (liquid && mode !== 'dark') return <GlassView glassEffectStyle="regular" style={style} {...props} />;
  if (liquid) return <View style={[{ backgroundColor: tk.panel.bg }, style]} {...props} />;
  return (
    <View
      style={[
        { backgroundColor: tk.panel.bg, boxShadow: tk.panel.shadow },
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
export function GlassLens({ moving = false, style }) {
  const { tokens: tk } = useTheme(), redact = useContext(Redact);
  if (liquid && !redact) {
    return (
      <GlassView
        pointerEvents="none"
        glassEffectStyle={{ style: moving ? 'clear' : 'regular', animate: true, animationDuration: 0.25 }}
        tintColor={moving ? undefined : tk.intentThumbGlass.tint}
        colorScheme={tk.composer.colorScheme}
        style={[lensFill, { backgroundColor: 'transparent' }, style]}
      />
    );
  }
  return <View pointerEvents="none" style={[lensFill, { backgroundColor: moving ? tk.intentThumbGlass.moving : tk.intentThumb }, style]} />;
}
