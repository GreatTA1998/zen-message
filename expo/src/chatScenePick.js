import { avatarHash } from './defaultAvatarPick.js';

/** Six calm, low-contrast atmospheric per-chat scenes paired with matching frosted outgoing bubble tints. */
export const CHAT_SCENES = [
  { id: 'morning-mist', outBubbleLight: 'rgba(217,236,223,0.88)', outBubbleDark: 'rgba(34,62,48,0.86)' },
  { id: 'coastal-dusk', outBubbleLight: 'rgba(244,228,214,0.88)', outBubbleDark: 'rgba(68,48,38,0.86)' },
  { id: 'warm-sand', outBubbleLight: 'rgba(240,233,218,0.88)', outBubbleDark: 'rgba(62,56,40,0.86)' },
  { id: 'pale-sky', outBubbleLight: 'rgba(216,232,245,0.88)', outBubbleDark: 'rgba(32,52,72,0.86)' },
  { id: 'lavender-mist', outBubbleLight: 'rgba(232,224,244,0.88)', outBubbleDark: 'rgba(52,42,70,0.86)' },
  { id: 'celadon-lake', outBubbleLight: 'rgba(214,236,232,0.88)', outBubbleDark: 'rgba(30,60,56,0.86)' },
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
