import { requireOptionalNativeModule } from 'expo-modules-core';

const Native = requireOptionalNativeModule('ZenMessageIntents');

export async function donateSentMessage(conversationId, displayName, isGroup = false) {
  if (!Native?.donateSentMessage || !conversationId) return;
  await Native.donateSentMessage(String(conversationId), String(displayName || conversationId), Boolean(isGroup));
}

export async function deleteConversationDonation(conversationId) {
  if (!Native?.deleteConversationDonation || !conversationId) return;
  await Native.deleteConversationDonation(String(conversationId));
}
