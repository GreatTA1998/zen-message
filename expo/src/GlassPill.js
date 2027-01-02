import { useContext } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { GlassView, isGlassEffectAPIAvailable, isLiquidGlassAvailable } from 'expo-glass-effect';
import { Redact, useTheme, web } from './chatTheme';
import { useDevComposer } from './devComposerSwitch'; // TEMP-COMPOSER
const liquid = Platform.OS === 'ios' && isLiquidGlassAvailable() && isGlassEffectAPIAvailable();
export const hasNativeGlass = liquid;

/** iOS 26 native Liquid Glass (regular, follows Light/Dark); elsewhere a luminous frosted glass surface. */
export function GlassPill({ style, ...props }) {
  const { mode, paper, tokens: tk } = useTheme(), redact = useContext(Redact), composer = props.testID === 'composer-bar';
  const devComposer = useDevComposer().composer; // TEMP-COMPOSER
  if (redact) return <View style={[{ backgroundColor: paper }, style]} {...props} />; // the masked capture must not see live glass blur of the thread beneath
  // TEMP-COMPOSER start: the footer is an absolute overlay directly above the message list.
  if (composer && devComposer.glass) {
    if (liquid) return <GlassView glassEffectStyle={devComposer.glass} tintColor={devComposer.tint} colorScheme={mode} style={[{ backgroundColor: 'transparent', opacity: 1 }, style]} {...props} />;
    if (web) return <View style={[{ backgroundColor: devComposer.tint ?? 'rgba(255,255,255,0.18)', boxShadow: tk.composer.shadow, backdropFilter: 'blur(24px) saturate(140%)', WebkitBackdropFilter: 'blur(24px) saturate(140%)' }, style]} {...props} />;
  }
  // TEMP-COMPOSER end
  // Composer adds a milky frosted tint inside UIGlassEffect so scrolling chat text blurs out behind the controls without a native build.
  const composerTint = tk.composer.glass;
  // Light composer: white frosted at 82% opacity.
  if (composer && mode === 'light') {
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
  const solidThumb = useDevComposer().thumb.solid; // TEMP-COMPOSER
  if (solidThumb && !moving) return <View pointerEvents="none" style={[lensFill, { backgroundColor: '#FFFFFF' }, style]} />; // TEMP-COMPOSER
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
