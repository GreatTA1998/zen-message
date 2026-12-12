import * as Haptics from 'expo-haptics';
import { web } from './chatTheme';
/** Subtle native haptic tick; no-op on web. */
export const tick = (style = 'Light') => { if (!web) Haptics.impactAsync(Haptics.ImpactFeedbackStyle[style]).catch(console.debug); };
