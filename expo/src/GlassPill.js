import { useContext } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { GlassView, isLiquidGlassAvailable } from 'expo-glass-effect';
import { Redact, useTheme, web } from './chatTheme';
const liquid = Platform.OS === 'ios' && isLiquidGlassAvailable();
export const hasNativeGlass = liquid;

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
 * iOS 26+: Apple's own clear, interactive Liquid Glass, without tint or backing. Elsewhere a close imitation.
 */
export function GlassLens({ style, mode = 'light' }) {
  const dark = mode === 'dark';
  if (liquid) return <GlassView pointerEvents="none" glassEffectStyle="clear" isInteractive colorScheme="auto" style={[lens.native, style]} />;
  return (
    <View pointerEvents="none" style={[lens.clip, dark ? lens.shadowDark : lens.shadow, { backgroundColor: 'rgba(255,255,255,0.25)' }, web && lens.webBlur, style]}>
      <View pointerEvents="none" style={lens.sheen} />
      <View pointerEvents="none" style={lens.lowerSheen} />
    </View>
  );
}

const lens = StyleSheet.create({
  native: { borderRadius: 999, overflow: 'visible', backgroundColor: 'transparent' },
  clip: { overflow: 'hidden', borderRadius: 999 },
  shadow: { boxShadow: 'inset 0 1px 1px rgba(255,255,255,0.95), inset 0 -1px 1px rgba(255,255,255,0.65), 0 2px 8px rgba(0,0,0,0.12)' },
  shadowDark: { boxShadow: 'inset 0 1px 1px rgba(255,255,255,0.65), inset 0 -1px 1px rgba(255,255,255,0.35), 0 2px 8px rgba(0,0,0,0.25)' },
  webBlur: { backdropFilter: 'blur(2px) saturate(140%)' },
  sheen: { position: 'absolute', top: 2, left: '12%', right: '12%', height: 2, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.45)' },
  lowerSheen: { position: 'absolute', bottom: 2, left: '20%', right: '20%', height: 1, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.3)' },
});
