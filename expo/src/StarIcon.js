import Svg, { Path } from 'react-native-svg';

/** Option A: rounded iOS-style 5-point star (SF Symbols proportions). */
export const STAR_PATH = 'M12 2.4c.5 0 .95.28 1.18.73l2.14 4.34c.19.39.56.66.99.72l4.79.7c1.08.16 1.51 1.48.73 2.24l-3.47 3.38c-.31.3-.45.74-.38 1.17l.82 4.77c.18 1.07-.94 1.89-1.91 1.38l-4.28-2.25a1.32 1.32 0 0 0-1.22 0l-4.28 2.25c-.97.51-2.09-.31-1.91-1.38l.82-4.77c.07-.43-.07-.87-.38-1.17L2.17 11.13c-.78-.76-.35-2.08.73-2.24l4.79-.7c.43-.06.8-.33.99-.72l2.14-4.34c.23-.45.68-.73 1.18-.73z';
export const STAR_GOLD = '#E5A00D', STAR_MUTED = '#9CA3AF';

export function StarIcon({ size = 17, color = STAR_GOLD }) {
  return <Svg width={size} height={size} viewBox="0 0 24 24"><Path d={STAR_PATH} fill={color} /></Svg>;
}
