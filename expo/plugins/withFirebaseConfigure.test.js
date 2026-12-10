import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { ensureConfigure } = require('./withFirebaseConfigure.js');

const expo58 = `import Expo
import React
import ReactAppDependencyProvider

@UIApplicationMain
public class AppDelegate: ExpoAppDelegate {
  public override func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil
  ) -> Bool {
    let delegate = ReactNativeDelegate()
    let factory = ExpoReactNativeFactory(delegate: delegate)
    delegate.dependencyProvider = RCTAppDependencyProvider()

    bindReactNativeFactory(factory)
    window = UIWindow(frame: UIScreen.main.bounds)

    factory.startReactNative(
      withModuleName: "main",
      in: window,
      launchOptions: launchOptions)

    return super.application(application, didFinishLaunchingWithOptions: launchOptions)
  }
}
`;

test('inserts FirebaseApp.configure before factory.startReactNative (Expo 58)', () => {
  const out = ensureConfigure(expo58);
  assert.match(out, /import FirebaseCore/);
  assert.match(out, /FirebaseApp\.configure\(\)/);
  assert.ok(out.indexOf('FirebaseApp.configure()') < out.indexOf('factory.startReactNative'));
  assert.equal(ensureConfigure(out), out, 'idempotent');
});

test('handles AppDelegate that already imported FirebaseCore without configure', () => {
  const src = expo58.replace('import Expo', 'import Expo\nimport FirebaseCore');
  const out = ensureConfigure(src);
  assert.equal((out.match(/import FirebaseCore/g) || []).length, 1);
  assert.match(out, /FirebaseApp\.configure\(\)/);
});
