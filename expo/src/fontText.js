import Original from 'react-native/Libraries/Text/Text';
import { StyleSheet } from 'react-native';
import { bindFontSheet, wrapFont } from './fontPrefs';

bindFontSheet(StyleSheet.flatten);
export default wrapFont(Original.default ?? Original, 'Text');
