import { useContext } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { GlassView, isLiquidGlassAvailable } from 'expo-glass-effect';
import { Redact, useTheme, web } from './chatTheme';
import { themeTokens } from './themeTokens.js';
const liquid = Platform.OS === 'ios' && isLiquidGlassAvailable();
export const hasNativeGlass = liquid;

/** iOS 26 native Liquid Glass (regular, follows Light/Dark); elsewhere a luminous frosted glass surface. */
export function GlassPill({ style, expanded = false, ...props }) {
  const { mode, paper, tokens: tk } = useTheme(), redact = useContext(Redact), composer = props.testID === 'composer-bar';
  if (redact) return <View style={[{ backgroundColor: paper }, style]} {...props} />; // the masked capture must not see live glass blur of the thread beneath
  // Composer adds a milky frosted tint inside UIGlassEffect so scrolling chat text blurs out behind the controls without a native build.
  const composerTint = tk.composer.glass;
  // Light composer: white frosted at 82% opacity.
  if (composer && mode === 'light') {
    return <View style={[{ backgroundColor: expanded ? tk.composer.expanded : tk.composer.glass, boxShadow: tk.composer.shadow }, style]} {...props} />;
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


/** Composer zen/defer/live thumb: one untinted clear glass surface stays mounted at rest and while lifted. */
export function GlassLens({ style, mode = 'light' }) {
  const dark = mode === 'dark';
  const lensTheme = themeTokens(mode).toggleLens;
  if (liquid) return <GlassView pointerEvents="none" glassEffectStyle={lensTheme.material} isInteractive colorScheme={mode} style={[lens.native, style]} />;
  return <View pointerEvents="none" style={[lens.fallback, { backgroundColor: lensTheme.fallback }, dark ? lens.shadowDark : lens.shadow, web && lens.webBlur, style]} />;
}

const lens = StyleSheet.create({
  native: { borderRadius: 999, overflow: 'visible', backgroundColor: 'transparent' },
  fallback: { borderRadius: 999 },
  shadow: { boxShadow: '0 2px 6px rgba(15,23,42,0.16)' },
  shadowDark: { boxShadow: '0 2px 6px rgba(0,0,0,0.3)' },
  webBlur: { backdropFilter: 'blur(2px) saturate(140%)' },
});
