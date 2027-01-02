import { useContext } from 'react';
import { Image, Text, View } from 'react-native';
import { avatarInitialsStyle } from './people';
import { DEFAULT_AVATARS, defaultAvatarFor } from './defaultAvatars';
import { avatarSeed } from './defaultAvatarPick';
import { useFont } from './fontPrefs';
import { Redact, useTheme } from './chatTheme';
import { useMediaUri } from './useMediaUri';
import { isMediaRef } from './mediaRef';

import { COMPONENT_COLORS } from './themeTokens.js';
export const LOGO = require('../assets/logo.jpg');
const round = (d) => ({ width: d, height: d, borderRadius: d / 2, alignItems: 'center', justifyContent: 'center' });

/** Photo (a zen-media ref from this person's own folder, media/<id>/, or a URL), else this person's default zen picture; masked to a plain disc while a bug-report capture redacts the screen. */
export function PersonAvatar({ id, name, uri: ref, avatarIndex, size = 54, style, testID, dashed }) {
  const redact = useContext(Redact), uri = useMediaUri(redact || (isMediaRef(ref) && !ref.includes(`/${id}/`)) ? null : ref);
  const disk = dashed ? size - 8 : size;
  const { scale } = useFont();
  const dark = useTheme().mode === 'dark', bg = dark ? COMPONENT_COLORS.avatarDarkBg : COMPONENT_COLORS.avatarLightBg, fg = dark ? COMPONENT_COLORS.avatarDarkText : COMPONENT_COLORS.avatarLightText;
  const defaultSource = Number.isInteger(avatarIndex)
    ? DEFAULT_AVATARS[((avatarIndex % DEFAULT_AVATARS.length) + DEFAULT_AVATARS.length) % DEFAULT_AVATARS.length]
    : defaultAvatarFor(avatarSeed(id, name));
  const face = uri ? (
    <Image testID={testID} source={{ uri }} resizeMode="cover" style={round(disk)} />
  ) : (
    redact ? (
      <View testID={testID} style={[round(disk), { backgroundColor: bg }]}>
        <Text style={{ color: fg, fontWeight: '600', ...avatarInitialsStyle('•', disk, scale) }}>•</Text>
      </View>
    ) : (
      <Image testID={testID} source={defaultSource} resizeMode="cover" style={[round(disk), { overflow: 'hidden', backgroundColor: bg }]} />
    )
  );
  return (
    <View style={[round(size), { overflow: 'hidden' }, style]}>{face}</View>
  );
}
