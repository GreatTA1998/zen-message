import { Platform, StyleSheet, View } from 'react-native';
import { GlassView, isLiquidGlassAvailable } from 'expo-glass-effect';
import { useTheme, web } from './chatTheme';

const liquid = Platform.OS === 'ios' && isLiquidGlassAvailable();

/** iOS 26 native Liquid Glass (regular, follows Light/Dark); elsewhere a translucent themed surface. */
export function GlassPill({ style, ...props }) {
  const { glass, edge } = useTheme();
  if (liquid) return <GlassView glassEffectStyle="regular" style={style} {...props} />;
  return <View style={[{ backgroundColor: glass, borderWidth: StyleSheet.hairlineWidth, borderColor: edge }, web && { backdropFilter: 'blur(20px)' }, style]} {...props} />;
}
