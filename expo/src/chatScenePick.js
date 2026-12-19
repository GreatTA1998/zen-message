import { avatarHash } from './defaultAvatarPick.js';

/** Six calm, atmospheric per-chat scenes paired with high-contrast (0.96 opacity) outgoing zen bubble tints that stay distinct from the wallpaper. */
export const CHAT_SCENES = [
  { id: 'morning-mist', outBubbleLight: 'rgba(226,244,233,0.96)', outBubbleDark: 'rgba(30,58,45,0.96)' },
  { id: 'coastal-dusk', outBubbleLight: 'rgba(232,240,248,0.96)', outBubbleDark: 'rgba(36,48,62,0.96)' },
  { id: 'warm-sand', outBubbleLight: 'rgba(229,241,234,0.96)', outBubbleDark: 'rgba(38,54,48,0.96)' },
  { id: 'pale-sky', outBubbleLight: 'rgba(226,241,252,0.96)', outBubbleDark: 'rgba(28,50,72,0.96)' },
  { id: 'lavender-mist', outBubbleLight: 'rgba(234,242,238,0.96)', outBubbleDark: 'rgba(36,52,50,0.96)' },
  { id: 'celadon-lake', outBubbleLight: 'rgba(226,245,241,0.96)', outBubbleDark: 'rgba(26,56,52,0.96)' },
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
