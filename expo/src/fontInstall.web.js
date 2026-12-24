import { bindFontSheet, installFontScale } from './fontPrefs';

const Text = require('react-native-web/dist/exports/Text/index.js').default;
const TextInput = require('react-native-web/dist/exports/TextInput/index.js').default;
installFontScale(require('react/jsx-runtime'), [Text, TextInput]);
bindFontSheet(require('react-native').StyleSheet.flatten);
