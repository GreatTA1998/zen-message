import { useContext } from 'react';
import { Platform, View } from 'react-native';
import { GlassView, isLiquidGlassAvailable } from 'expo-glass-effect';
import { Redact, useTheme, web } from './chatTheme';
const liquid = Platform.OS === 'ios' && isLiquidGlassAvailable();

/** iOS 26 native Liquid Glass (regular, follows Light/Dark); elsewhere a luminous frosted glass surface. */
export function GlassPill({ style, ...props }) {
  const { mode, paper } = useTheme(), redact = useContext(Redact), composer = props.testID === 'composer-bar';
  if (redact) return <View style={[{ backgroundColor: paper }, style]} {...props} />; // the masked capture must not see live glass blur of the thread beneath
  // The composer uses the frosted 'regular' glass too: 'clear' left scrolling chat text sharp and refracted behind the controls.
  if (liquid) return <GlassView glassEffectStyle="regular" style={style} {...props} />;
  const bg = mode === 'dark'
    ? (composer ? 'rgba(26,31,43,0.72)' : 'rgba(26,31,43,0.80)')
    : (composer ? 'rgba(255,255,255,0.68)' : 'rgba(255,255,255,0.76)');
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
