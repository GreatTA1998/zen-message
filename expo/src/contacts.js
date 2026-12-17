import { Image, Text, View } from 'react-native';
import { avatarGlyph } from './people';
import { useTheme } from './chatTheme';
import { useMediaUri } from './useMediaUri';

export const LOGO = require('../assets/logo.jpg');

export function PersonAvatar({ id, name, uri: ref, size = 54, style, testID, dashed }) {
  const uri = useMediaUri(ref);
  const disk = dashed ? size - 8 : size;
  const dark = useTheme().mode === 'dark', bg = dark ? '#2A3040' : '#E6E7EA', fg = dark ? '#C9D0DC' : '#4A4F59';
  const face = uri ? (
    <Image testID={testID} source={{ uri }} resizeMode="cover" style={{ width: disk, height: disk, borderRadius: disk / 2 }} />
  ) : (
    <View testID={testID} style={{ width: disk, height: disk, borderRadius: disk / 2, backgroundColor: bg, alignItems: 'center', justifyContent: 'center' }}>
      <Text style={{ color: fg, fontSize: Math.round(disk * 0.34), fontWeight: '600' }}>{avatarGlyph(name, id)}</Text>
    </View>
  );
  return (
    <View style={[{ width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }, style]}>{face}</View>
  );
}
