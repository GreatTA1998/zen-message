import { useContext } from 'react';
import { Platform, View } from 'react-native';
import { GlassView, isLiquidGlassAvailable } from 'expo-glass-effect';
import { Redact, useTheme, web } from './chatTheme';
const liquid = Platform.OS === 'ios' && isLiquidGlassAvailable();
/** iOS 26 native Liquid Glass (regular, follows Light/Dark); elsewhere a translucent themed surface. */
export function GlassPill({ style, ...props }) {
  const { glass, paper } = useTheme(), redact = useContext(Redact), composer = props.testID === 'composer-bar';
  if (redact) return <View style={[{ backgroundColor: paper }, style]} {...props} />; // the masked capture must not see live glass blur of the thread beneath
  if (liquid) return <GlassView glassEffectStyle={composer ? "clear" : "regular"} style={style} {...props} />;
  return <View style={[{ backgroundColor: composer ? glass : glass.replace('0.45', '0.72'), boxShadow: '0 2px 16px rgba(0,0,0,0.14)' }, web && { backdropFilter: 'blur(20px)' }, style]} {...props} />;
}
