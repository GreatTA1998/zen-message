import { withExternalFlow } from './externalFlow.js';
import { Platform } from 'react-native';
import { File } from 'expo-file-system';
import * as ImagePicker from 'expo-image-picker';
import { photoFromPickerAsset } from './delivery.js';
import { ensureMessagePhoto, uriToDataUrl } from './clipboardPhoto.js';
import { validateAttachment } from './attachments.js';
import { PHOTO_QUALITY } from './photoShrink.js';
import { validateAudioFile } from './audioFiles.js';

/** "File": any document. Audio files keep the existing audio validation (25 MB, supported formats). */
export async function pickAnyFile() {
  const picked = await withExternalFlow(() => File.pickFileAsync({ mimeTypes: ['*/*'] }));
  if (!picked || picked.canceled || !picked.result) return { canceled: true, file: null, error: null };
  const f = Array.isArray(picked.result) ? picked.result[0] : picked.result;
  const asset = { uri: f.uri, name: f.name, mimeType: f.type || '', size: f.size ?? undefined };
  const input = { uri: asset.uri, file: asset.file, name: asset.name, mimeType: asset.mimeType, size: asset.size };
  const checked = validateAttachment(input);
  if (checked.ok && checked.file.kind === 'audio') {
    const audio = validateAudioFile(input);
    if (!audio.ok) return { canceled: false, file: null, error: audio.error };
    return { canceled: false, file: { ...audio.file, kind: 'audio' }, error: null };
  }
  if (!checked.ok) return { canceled: false, file: null, error: checked.error };
  return { canceled: false, file: checked.file, error: null };
}

const isVideoAsset = (a) => a?.type === 'video' || a?.type === 'pairedVideo' || String(a?.mimeType || '').startsWith('video/');

async function photoFromAsset(asset) {
  let dataUrl = photoFromPickerAsset(asset);
  if (!dataUrl && Platform.OS === 'web' && typeof asset.uri === 'string') dataUrl = await uriToDataUrl(asset.uri, asset.mimeType);
  if (typeof asset.uri === 'string' && asset.uri.startsWith('blob:')) URL.revokeObjectURL(asset.uri);
  return dataUrl ? ensureMessagePhoto(dataUrl, { sourceUri: asset.uri }) : null;
}

/** "Photos & Videos": library images and videos in selection order, up to 10. Items: { photo } or { file } or { error }. */
export async function pickLibraryMedia() {
  if (!(await withExternalFlow(() => ImagePicker.requestMediaLibraryPermissionsAsync())).granted) return [];
  const options = { mediaTypes: ['images', 'videos'], quality: PHOTO_QUALITY, base64: true, exif: false, allowsMultipleSelection: true, selectionLimit: 10, orderedSelection: true, presentationStyle: 'pageSheet' };
  if (Platform.OS === 'ios') options.preferredAssetRepresentationMode = ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible;
  const result = await withExternalFlow(() => ImagePicker.launchImageLibraryAsync(options));
  const items = [];
  for (const asset of result.canceled ? [] : result.assets ?? []) {
    if (isVideoAsset(asset)) {
      const checked = validateAttachment({ uri: asset.uri, file: asset.file, name: asset.fileName || (Platform.OS === 'web' ? asset.file?.name : '') || 'video.mp4', mimeType: asset.mimeType || asset.file?.type || 'video/mp4', size: asset.fileSize ?? asset.file?.size, duration: asset.duration, kind: 'video' });
      items.push(checked.ok ? { file: checked.file } : { error: checked.error });
    } else {
      const photo = await photoFromAsset(asset);
      if (photo) items.push({ photo });
    }
  }
  return items;
}
