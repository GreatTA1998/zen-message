import { bindFontSheet, installFontScale } from './fontPrefs';

const Text = require('react-native/Libraries/Text/Text').default;
const TextInput = require('react-native/Libraries/Components/TextInput/TextInput').default;
installFontScale(require('react/jsx-runtime'), [Text, TextInput]);
bindFontSheet(require('react-native').StyleSheet.flatten);
