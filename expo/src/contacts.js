import { Image, Text, View } from 'react-native';
import { avatarGlyph, avatarTone } from './people';
import { useTheme } from './chatTheme';

export const LOGO = require('../assets/logo.jpg');

export function PersonAvatar({ id, name, uri, size = 54, style, testID, dashed }) {
  const disk = dashed ? size - 8 : size;
  const { ink, paper, mode } = useTheme(), { bg, fg } = avatarTone(id, mode === 'dark');
  const face = uri ? (
    <Image testID={testID} source={{ uri }} resizeMode="cover" style={{ width: disk, height: disk, borderRadius: disk / 2 }} />
  ) : (
    <View testID={testID} style={{ width: disk, height: disk, borderRadius: disk / 2, backgroundColor: bg, alignItems: 'center', justifyContent: 'center' }}>
      <Text style={{ color: fg, fontSize: Math.round(disk * 0.34), fontWeight: '600' }}>{avatarGlyph(name, id)}</Text>
    </View>
  );
  return (
    <View
      style={[{ width: size, height: size, borderRadius: size / 2, borderWidth: dashed ? 2 : 1, borderColor: ink, ...(dashed ? { borderStyle: 'dashed', alignItems: 'center', justifyContent: 'center', backgroundColor: paper } : { overflow: 'hidden' }) }, style]}
    >
      {face}
    </View>
  );
}
