import { Platform, View } from 'react-native';
import { GlassView, isLiquidGlassAvailable } from 'expo-glass-effect';
import { useTheme, web } from './chatTheme';
const liquid = Platform.OS === 'ios' && isLiquidGlassAvailable();
/** iOS 26 native Liquid Glass (regular, follows Light/Dark); elsewhere a translucent themed surface. */
export function GlassPill({ style, ...props }) {
  const { glass } = useTheme();
  if (liquid) return <GlassView glassEffectStyle="regular" style={style} {...props} />;
  return <View style={[{ backgroundColor: glass, boxShadow: '0 2px 16px rgba(0,0,0,0.14)' }, web && { backdropFilter: 'blur(20px)' }, style]} {...props} />;
}
