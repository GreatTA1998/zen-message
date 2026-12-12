import * as Real from 'react-native';
import { bindFontSheet, wrapFont } from './fontPrefs';

export * from 'react-native';

bindFontSheet(Real.StyleSheet.flatten);
export const Text = wrapFont(Real.Text, 'Text');
export const TextInput = wrapFont(Real.TextInput, 'TextInput');
