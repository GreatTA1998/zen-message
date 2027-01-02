import { CHAT_SCENES, chatSceneIndex } from './chatScenePick';

/** Each per-chat scene has a light daytime painting and a matching night painting for dark mode. */
export const CHAT_SCENE_ASSETS = {
  'morning-mist': { light: require('../assets/scenes/morning-mist.jpg'), dark: require('../assets/scenes/morning-mist-dark.jpg') },
  'coastal-dusk': { light: require('../assets/scenes/coastal-dusk.jpg'), dark: require('../assets/scenes/coastal-dusk-dark.jpg') },
  'warm-sand': { light: require('../assets/scenes/warm-sand.jpg'), dark: require('../assets/scenes/warm-sand-dark.jpg') },
  'pale-sky': { light: require('../assets/scenes/pale-sky.jpg'), dark: require('../assets/scenes/pale-sky-dark.jpg') },
  'lavender-mist': { light: require('../assets/scenes/lavender-mist.jpg'), dark: require('../assets/scenes/lavender-mist-dark.jpg') },
  'celadon-lake': { light: require('../assets/scenes/celadon-lake.jpg'), dark: require('../assets/scenes/celadon-lake-dark.jpg') },
};

/** Returns scene metadata + static image source for a chat/contact ID in the given color scheme. */
export function chatSceneAsset(chatId, colorScheme) {
  const scene = CHAT_SCENES[chatSceneIndex(chatId)];
  const pair = CHAT_SCENE_ASSETS[scene.id];
  return { ...scene, source: colorScheme === 'dark' ? pair.dark : pair.light };
}
