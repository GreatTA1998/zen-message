import { useContext } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { GlassView, isLiquidGlassAvailable } from 'expo-glass-effect';
import { Redact, useTheme, web } from './chatTheme';
import { intentActiveColor } from './themeTokens.js'; // TEMP-TUNER
import { useTune } from './devTuner'; // TEMP-TUNER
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


const tintRGB = {
  white: [255, 255, 255],
  slate: [203, 213, 225],
  warm: [246, 235, 215],
};

/** Composer zen/defer/live thumb: one glass surface stays mounted at rest and while lifted. */
export function GlassLens({ style, mode = 'light', intent = 'anytime', solidColor }) {
  const dark = mode === 'dark';
  const material = useTune('material', 'clear'); // TEMP-TUNER
  const tintName = useTune('tint', 'white'); // TEMP-TUNER
  const strength = useTune('strength', 0.2); // TEMP-TUNER
  const solidTinted = useTune('solidTinted', false); // TEMP-TUNER
  const intentColor = useTune('intentColor', 'label'); // TEMP-TUNER
  // TEMP-TUNER start
  const activeIntent = intentActiveColor(mode, intent);
  const activeIntentRGB = [1, 3, 5].map((i) => parseInt(activeIntent.slice(i, i + 2), 16));
  const rgb = intentColor === 'labelAndThumb' ? activeIntentRGB : tintName === 'intent' ? activeIntentRGB : tintRGB[tintName];
  // TEMP-TUNER end
  const tint = rgb && strength > 0 ? 'rgba(' + rgb.join(',') + ',' + strength + ')' : undefined;
  if (material === 'solid') {
    // TEMP-TUNER start
    let fill = solidColor;
    if ((solidTinted || intentColor === 'labelAndThumb') && rgb) { // TEMP-TUNER
      const base = solidColor.startsWith('#') ? [1, 3, 5].map((i) => parseInt(solidColor.slice(i, i + 2), 16)) : solidColor.split('(')[1].split(')')[0].split(',').slice(0, 3).map(Number);
      fill = 'rgb(' + base.map((c, i) => Math.round(c + (rgb[i] - c) * strength)).join(',') + ')';
    }
    // TEMP-TUNER end
    return <View pointerEvents="none" style={[{ borderRadius: 999, backgroundColor: fill }, style]} />;
  }
  if (liquid) return <GlassView pointerEvents="none" tintColor={tint} glassEffectStyle={material} isInteractive colorScheme={mode} style={[lens.native, style]} />;
  return (
    <View pointerEvents="none" style={[lens.fallback, dark ? lens.shadowDark : lens.shadow, material === 'regular' && (dark ? lens.regularDark : lens.regular), web && (material === 'regular' ? lens.webRegular : lens.webBlur), style]}>
      {tint ? <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: tint, borderRadius: 999 }]} /> : null}
    </View>
  );
}

const lens = StyleSheet.create({
  native: { borderRadius: 999, overflow: 'visible', backgroundColor: 'transparent' },
  fallback: { borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.12)' },
  regular: { backgroundColor: 'rgba(255,255,255,0.45)' },
  regularDark: { backgroundColor: 'rgba(100,116,139,0.4)' },
  shadow: { boxShadow: '0 2px 6px rgba(15,23,42,0.16)' },
  shadowDark: { boxShadow: '0 2px 6px rgba(0,0,0,0.3)' },
  webBlur: { backdropFilter: 'blur(2px) saturate(140%)' },
  webRegular: { backdropFilter: 'blur(12px) saturate(160%)' },
});
