const path = require('path');
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);
config.projectRoot = __dirname;
config.watchFolders = [__dirname];
config.resolver.nodeModulesPaths = [path.resolve(__dirname, 'node_modules')];

const here = (...parts) => path.resolve(__dirname, ...parts);
const fontRN = here('src/fontReactNative.js');
const fontText = here('src/fontText.js');
const fontTextWeb = here('src/fontText.web.js');
const fontInput = here('src/fontTextInput.js');
const fontInputWeb = here('src/fontTextInput.web.js');
const wrappers = new Set([fontRN, fontText, fontTextWeb, fontInput, fontInputWeb]);
const resolveRequest = config.resolver.resolveRequest;

config.resolver.resolveRequest = (context, moduleName, platform) => {
  const origin = path.resolve(context.originModulePath);
  if (!wrappers.has(origin)) {
    if (moduleName === 'react-native') return { type: 'sourceFile', filePath: fontRN };
    if (moduleName === 'react-native-web/dist/exports/Text' || /(^|\/)Libraries\/Text\/Text(\.js)?$/.test(moduleName)) {
      return { type: 'sourceFile', filePath: platform === 'web' ? fontTextWeb : fontText };
    }
    if (moduleName === 'react-native-web/dist/exports/TextInput' || /(^|\/)Libraries\/Components\/TextInput\/TextInput(\.js)?$/.test(moduleName)) {
      return { type: 'sourceFile', filePath: platform === 'web' ? fontInputWeb : fontInput };
    }
  }
  return (typeof resolveRequest === 'function' ? resolveRequest : context.resolveRequest)(context, moduleName, platform);
};

module.exports = config;
