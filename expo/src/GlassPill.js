import { useContext } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { GlassView, isLiquidGlassAvailable } from 'expo-glass-effect';
import { Redact, useTheme, web } from './chatTheme';
const liquid = Platform.OS === 'ios' && isLiquidGlassAvailable();

/** iOS 26 native Liquid Glass (regular, follows Light/Dark); elsewhere a luminous frosted glass surface. */
export function GlassPill({ style, ...props }) {
  const { mode, paper, tokens: tk } = useTheme(), redact = useContext(Redact), composer = props.testID === 'composer-bar';
  if (redact) return <View style={[{ backgroundColor: paper }, style]} {...props} />; // the masked capture must not see live glass blur of the thread beneath
  // Composer adds a milky frosted tint inside UIGlassEffect so scrolling chat text blurs out behind the controls without a native build.
  const composerTint = tk.composer.glass;
  // Light native composer uses the deeper translucent glass token, keeping the light active toggle visible.
  if (composer && mode === 'light' && !web && liquid) {
    return <View style={[{ backgroundColor: tk.composer.nativeGlass, boxShadow: tk.composer.shadow }, style]} {...props} />;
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

/**
 * Lifted thumb lens for the composer zen/defer/live switcher.
 * iOS 26+: Apple's own clear, interactive Liquid Glass. Elsewhere a close imitation:
 * translucent white fill, a soft specular sheen toward the top, and a soft shadow. No outlines.
 */
export function GlassLens({ style, mode = 'light' }) {
  const dark = mode === 'dark';
  if (liquid) return <GlassView glassEffectStyle="clear" isInteractive colorScheme={dark ? 'dark' : 'light'} style={[lens.clip, style]} />;
  return (
    <View style={[lens.clip, lens.shadow, { backgroundColor: dark ? 'rgba(255,255,255,0.20)' : 'rgba(255,255,255,0.46)' }, web && lens.webBlur, style]}>
      <View pointerEvents="none" style={[lens.sheen, { backgroundColor: dark ? 'rgba(255,255,255,0.16)' : 'rgba(255,255,255,0.55)' }]} />
    </View>
  );
}

const lens = StyleSheet.create({
  clip: { overflow: 'hidden', borderRadius: 999 },
  shadow: { boxShadow: '0 6px 16px rgba(0,0,0,0.18), 0 1px 3px rgba(0,0,0,0.10)' },
  webBlur: { backdropFilter: 'blur(10px) saturate(180%)' },
  sheen: { position: 'absolute', top: 1, left: '8%', right: '8%', height: '42%', borderRadius: 999 },
});
