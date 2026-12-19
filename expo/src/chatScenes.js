import { createContext } from 'react';
import { CHAT_SCENES, chatSceneIndex } from './chatScenePick';

export const CHAT_SCENE_ASSETS = [
  require('../assets/scenes/morning-mist.jpg'),
  require('../assets/scenes/coastal-dusk.jpg'),
  require('../assets/scenes/warm-sand.jpg'),
  require('../assets/scenes/pale-sky.jpg'),
  require('../assets/scenes/lavender-mist.jpg'),
  require('../assets/scenes/celadon-lake.jpg'),
];

/** Returns scene metadata + static image source for a chat/contact ID. */
export function chatSceneAsset(chatId) {
  const idx = chatSceneIndex(chatId);
  return { ...CHAT_SCENES[idx], source: CHAT_SCENE_ASSETS[idx] };
}

/** Active chat scene metadata for high-contrast outgoing zen bubble tints at any thread depth. */
export const ChatSceneContext = createContext(CHAT_SCENES[0]);
