import { useCallback, useMemo } from 'react';
import { Platform } from 'react-native';
import { useLinkingURL } from 'expo-linking';
import { useShareIntent } from 'expo-share-intent';
import { normalizeSharedPayload } from './shareIntent';

const DISABLED = Platform.OS === 'web';

/** Receive incoming iOS/Android share sheet payloads (photos, audio files, text, links, and preselected chat ID). */
export function useIncomingShare() {
  const url = useLinkingURL();
  const { hasShareIntent, shareIntent, resetShareIntent } = useShareIntent({
    disabled: DISABLED,
    resetOnBackground: false,
  });

  const sharedPayload = useMemo(() => {
    if (DISABLED || !hasShareIntent) return null;
    return normalizeSharedPayload(shareIntent, url);
  }, [hasShareIntent, shareIntent, url]);

  const clearShare = useCallback(() => {
    resetShareIntent(true);
  }, [resetShareIntent]);

  return { sharedPayload, clearShare };
}
