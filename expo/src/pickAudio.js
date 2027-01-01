import { withExternalFlow } from './externalFlow.js';
import * as DocumentPicker from 'expo-document-picker';
import { AUDIO_PICKER_TYPES, validateAudioFile } from './audioFiles.js';

/** Pick a single audio file from Files / Drive / browser file input. */
export async function pickAudioFile() {
  const result = await withExternalFlow(() => DocumentPicker.getDocumentAsync({
    type: AUDIO_PICKER_TYPES,
    copyToCacheDirectory: true,
    multiple: false,
  }));
  if (result.canceled || !result.assets?.length) return { canceled: true, file: null, error: null };
  const asset = result.assets[0];
  const checked = validateAudioFile({
    uri: asset.uri,
    file: asset.file,
    name: asset.name,
    mimeType: asset.mimeType,
    size: asset.size,
  });
  if (!checked.ok) return { canceled: false, file: null, error: checked.error };
  return { canceled: false, file: checked.file, error: null };
}
