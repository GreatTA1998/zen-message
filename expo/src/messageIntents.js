import { Platform } from 'react-native';

/** Donate an outgoing message intent on iOS so this chat can appear in the iOS Share Sheet suggestions row. */
export function donateSentMessageIntent({ conversationId, displayName, isGroup = false } = {}) {
  if (Platform.OS !== 'ios' || !conversationId) return;
  import('../modules/zen-message-intents')
    .then((m) => m.donateSentMessage(conversationId, displayName || conversationId, Boolean(isGroup)))
    .catch(() => {});
}
