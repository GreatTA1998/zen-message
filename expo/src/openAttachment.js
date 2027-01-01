import { withExternalFlow } from './externalFlow.js';
import { Linking, Platform, Share } from 'react-native';
import { Directory, File, Paths } from 'expo-file-system';
import { storedAttachmentKind } from './attachments.js';

/** True when this runtime can play video inline (web <video>, or a native video module in the binary). */
export function canPlayVideoInline() {
  if (Platform.OS === 'web') return typeof document !== 'undefined';
  try {
    // eslint-disable-next-line global-require
    const { requireOptionalNativeModule } = require('expo');
    return Boolean(requireOptionalNativeModule?.('ExpoVideo'));
  } catch { return false; }
}

const safeName = (name, fallback) => {
  const base = String(name || '').split(/[\\/]/).pop().replace(/[\u0000-\u001f\u007f:*?"<>|]/g, '').trim();
  return base || fallback;
};

/**
 * Open or preview an attachment.
 * Web: new tab. Native: download to cache under its real filename, then Quick Look (iOS) / the system viewer (Android);
 * if nothing can preview it, the iOS share sheet, else the download URL in the browser.
 */
export async function openAttachment(url, file) {
  if (!url) return false;
  if (Platform.OS === 'web') {
    if (typeof window !== 'undefined') window.open(url, '_blank', 'noopener,noreferrer');
    return true;
  }
  try {
    const kind = storedAttachmentKind(file);
    const dir = new Directory(Paths.cache, 'zen-attachments');
    if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
    const name = safeName(file?.name, kind === 'video' ? 'video.mp4' : 'file');
    const target = new File(dir, name);
    const local = await File.downloadFileAsync(url, target, { idempotent: true });
    try {
      if (await local.canPreview()) { await withExternalFlow(() => local.preview(), { handoff: Platform.OS === 'android' }); return true; }
    } catch { /* fall through to share */ }
    if (Platform.OS === 'ios') { await withExternalFlow(() => Share.share({ url: local.uri })); return true; }
  } catch { /* fall through to browser */ }
  try { await withExternalFlow(() => Linking.openURL(url), { handoff: true }); return true; } catch { return false; }
}

/** Native player module, loaded only by binaries that contain expo-video. */
export function nativeVideoPlayer() {
  if (Platform.OS === 'web' || !canPlayVideoInline()) return null;
  try {
    // eslint-disable-next-line global-require
    return require('./NativeVideoPlayer').default;
  } catch { return null; }
}
