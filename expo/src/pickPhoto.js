import { withExternalFlow } from './externalFlow.js';
import { Platform } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { photoFromPickerAsset } from './delivery.js';
import { ensureMessagePhoto, uriToDataUrl } from './clipboardPhoto.js';
import { PHOTO_QUALITY } from './photoShrink.js';

const pickerOptions = (forCamera) => {
  const options = { mediaTypes: ['images'], quality: PHOTO_QUALITY, base64: true, exif: false };
  if (!forCamera && Platform.OS === 'ios') {
    options.preferredAssetRepresentationMode = ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible;
  }
  return options;
};

async function photoFromResult(result, all = false, maxEdge) {
  const photos = [];
  for (const asset of result.canceled ? [] : (all ? result.assets : result.assets?.slice(0, 1)) ?? []) {
    let dataUrl = photoFromPickerAsset(asset);
    if (!dataUrl && Platform.OS === 'web' && typeof asset.uri === 'string') dataUrl = await uriToDataUrl(asset.uri, asset.mimeType);
    if (typeof asset.uri === 'string' && asset.uri.startsWith('blob:')) URL.revokeObjectURL(asset.uri);
    const photo = dataUrl ? await ensureMessagePhoto(dataUrl, { sourceUri: asset.uri, maxEdge }) : null;
    if (photo) photos.push(photo);
  }
  return all ? photos : photos[0] ?? null;
}

/** Library photos in selection order: up to 10 from the system sheet over the chat (multi), or the first one (bug report). */
export async function pickLibraryPhoto(multi = false) {
  const photos = (await withExternalFlow(() => ImagePicker.requestMediaLibraryPermissionsAsync())).granted
    ? await photoFromResult(await withExternalFlow(() => ImagePicker.launchImageLibraryAsync({ ...pickerOptions(false), ...(multi && { allowsMultipleSelection: true, selectionLimit: 10, orderedSelection: true, presentationStyle: 'pageSheet' }) })), multi)
    : null;
  return multi ? photos ?? [] : photos;
}

export async function pickCameraPhoto() {
  return (await withExternalFlow(() => ImagePicker.requestCameraPermissionsAsync())).granted
    ? photoFromResult(await withExternalFlow(() => ImagePicker.launchCameraAsync(pickerOptions(true))))
    : null;
}

/** Profile photo: the system square crop (native), shrunk to a 256px avatar. */
export async function pickAvatarPhoto() {
  return (await withExternalFlow(() => ImagePicker.requestMediaLibraryPermissionsAsync())).granted
    ? photoFromResult(await withExternalFlow(() => ImagePicker.launchImageLibraryAsync({ ...pickerOptions(false), allowsEditing: true, aspect: [1, 1] })), false, 256)
    : null;
}
