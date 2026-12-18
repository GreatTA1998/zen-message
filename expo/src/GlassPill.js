import { useContext } from 'react';
import { Platform, View } from 'react-native';
import { GlassView, isLiquidGlassAvailable } from 'expo-glass-effect';
import { Redact, useTheme, web } from './chatTheme';
const liquid = Platform.OS === 'ios' && isLiquidGlassAvailable();

/** iOS 26 native Liquid Glass (regular, follows Light/Dark); elsewhere a luminous frosted glass surface. */
export function GlassPill({ style, ...props }) {
  const { mode, paper } = useTheme(), redact = useContext(Redact), composer = props.testID === 'composer-bar';
  if (redact) return <View style={[{ backgroundColor: paper }, style]} {...props} />; // the masked capture must not see live glass blur of the thread beneath
  // Composer adds a milky frosted tint inside UIGlassEffect so scrolling chat text blurs out behind the controls without a native build.
  const composerTint = mode === 'dark' ? 'rgba(26,31,43,0.68)' : 'rgba(255,255,255,0.68)';
  if (liquid) return <GlassView glassEffectStyle="regular" tintColor={composer ? composerTint : undefined} style={style} {...props} />;
  const bg = mode === 'dark'
    ? (composer ? (web ? 'rgba(26,31,43,0.72)' : 'rgba(26,31,43,0.88)') : 'rgba(26,31,43,0.80)')
    : (composer ? (web ? 'rgba(255,255,255,0.68)' : 'rgba(255,255,255,0.88)') : 'rgba(255,255,255,0.76)');
  return (
    <View
      style={[
        { backgroundColor: bg, boxShadow: mode === 'dark' ? '0 0 0 0.5px rgba(255,255,255,0.16), 0 10px 28px rgba(0,0,0,0.42)' : '0 0 0 0.5px rgba(255,255,255,0.78), 0 10px 28px rgba(0,0,0,0.08)' },
        web && { backdropFilter: 'blur(24px) saturate(180%)' },
        style,
      ]}
      {...props}
    />
  );
}
