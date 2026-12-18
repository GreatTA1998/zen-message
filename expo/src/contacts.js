import { useContext } from 'react';
import { Image, Text, View } from 'react-native';
import { avatarGlyph, avatarInitialsStyle } from './people';
import { useFont } from './fontPrefs';
import { Redact, useTheme } from './chatTheme';
import { useMediaUri } from './useMediaUri';
import { isMediaRef } from './mediaRef';

export const LOGO = require('../assets/logo.jpg');
const round = (d) => ({ width: d, height: d, borderRadius: d / 2, alignItems: 'center', justifyContent: 'center' });

/** Photo (a zen-media ref from this person's own folder, media/<id>/, or a URL) or initials; masked while a bug-report capture redacts the screen. */
export function PersonAvatar({ id, name, uri: ref, size = 54, style, testID, dashed }) {
  const redact = useContext(Redact), uri = useMediaUri(redact || (isMediaRef(ref) && !ref.includes(`/${id}/`)) ? null : ref);
  const disk = dashed ? size - 8 : size;
  const { scale } = useFont();
  const dark = useTheme().mode === 'dark', bg = dark ? '#2A3040' : '#E6E7EA', fg = dark ? '#C9D0DC' : '#4A4F59';
  const face = uri ? (
    <Image testID={testID} source={{ uri }} resizeMode="cover" style={round(disk)} />
  ) : (
    <View testID={testID} style={[round(disk), { backgroundColor: bg }]}>
      <Text style={{ color: fg, fontWeight: '600', ...avatarInitialsStyle(redact ? '•' : avatarGlyph(name, id), disk, scale) }}>{redact ? '•' : avatarGlyph(name, id)}</Text>
    </View>
  );
  return (
    <View style={[round(size), { overflow: 'hidden' }, style]}>{face}</View>
  );
}
