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

async function photoFromResult(result) {
  const asset = result.canceled ? null : result.assets?.[0];
  if (!asset) return null;
  let dataUrl = photoFromPickerAsset(asset);
  if (!dataUrl && Platform.OS === 'web' && typeof asset.uri === 'string') dataUrl = await uriToDataUrl(asset.uri, asset.mimeType);
  if (typeof asset.uri === 'string' && asset.uri.startsWith('blob:')) URL.revokeObjectURL(asset.uri);
  const photo = dataUrl ? await ensureMessagePhoto(dataUrl, { sourceUri: asset.uri }) : null;
  if (!photo) { const error = new Error('photo_prepare_failed'); error.code = 'photo_prepare_failed'; throw error; }
  return photo;
}

export async function pickLibraryPhoto() {
  return (await ImagePicker.requestMediaLibraryPermissionsAsync()).granted
    ? photoFromResult(await ImagePicker.launchImageLibraryAsync(pickerOptions(false)))
    : null;
}

export async function pickCameraPhoto() {
  return (await ImagePicker.requestCameraPermissionsAsync()).granted
    ? photoFromResult(await ImagePicker.launchCameraAsync(pickerOptions(true)))
    : null;
}
