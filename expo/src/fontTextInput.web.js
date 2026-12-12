import Original from 'react-native-web/dist/exports/TextInput/index.js';
import { StyleSheet } from 'react-native';
import { bindFontSheet, wrapFont } from './fontPrefs';

bindFontSheet(StyleSheet.flatten);
export default wrapFont(Original, 'TextInput');
