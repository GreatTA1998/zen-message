import { avatarHash } from './defaultAvatarPick.js';

/** Six calm, atmospheric per-chat scenes. */
export const CHAT_SCENES = [
  { id: 'morning-mist' },
  { id: 'coastal-dusk' },
  { id: 'warm-sand' },
  { id: 'pale-sky' },
  { id: 'lavender-mist' },
  { id: 'celadon-lake' },
];

export const CHAT_SCENE_COUNT = CHAT_SCENES.length;

/** Deterministic scene index for a chat/contact ID (empty/nullish falls back to morning-mist). */
export function chatSceneIndex(chatId) {
  const key = String(chatId ?? '').trim().toUpperCase();
  if (!key) return 0;
  return avatarHash(key) % CHAT_SCENE_COUNT;
}

/** Deterministic scene metadata for a chat/contact ID. */
export const chatSceneForId = (chatId) => CHAT_SCENES[chatSceneIndex(chatId)];
