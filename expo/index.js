import './src/fontInstall';
import { startDeviceTelemetry } from './src/deviceTelemetry';

// Install JS error handlers before the app loads, so boot errors are reported too.
startDeviceTelemetry();
import { registerRootComponent } from 'expo';

import App from './App';

// registerRootComponent calls AppRegistry.registerComponent('main', () => App);
// It also ensures that whether you load the app in Expo Go or in a native build,
// the environment is set up appropriately
registerRootComponent(App);
