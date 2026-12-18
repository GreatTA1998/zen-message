import { defaultAvatarIndex } from './defaultAvatarPick';
export { avatarSeed, defaultAvatarIndex } from './defaultAvatarPick';

/** Nine cohesive zen illustrations used wherever a person or group has no custom photo. */
export const DEFAULT_AVATAR_NAMES = ['hills', 'wave', 'blossom', 'ginkgo', 'pebbles', 'moon', 'tea', 'koi', 'pine'];
export const DEFAULT_AVATARS = [
  require('../assets/avatars/hills.jpg'),
  require('../assets/avatars/wave.jpg'),
  require('../assets/avatars/blossom.jpg'),
  require('../assets/avatars/ginkgo.jpg'),
  require('../assets/avatars/pebbles.jpg'),
  require('../assets/avatars/moon.jpg'),
  require('../assets/avatars/tea.jpg'),
  require('../assets/avatars/koi.jpg'),
  require('../assets/avatars/pine.jpg'),
];

/** Static asset for a seed, for <Image source={...} />. */
export const defaultAvatarFor = (seed) => DEFAULT_AVATARS[defaultAvatarIndex(seed)];
