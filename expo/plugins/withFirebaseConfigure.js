const { IOSConfig, withDangerousMod, WarningAggregator } = require('@expo/config-plugins');
const fs = require('fs');

/**
 * RNFirebase's AppDelegate plugin can import FirebaseCore but skip configure() on
 * Expo SDK 58+ AppDelegate shapes. Ensure FirebaseApp.configure() runs early.
 */
function ensureConfigure(contents) {
  if (contents.includes('FirebaseApp.configure()') || contents.includes('[FIRApp configure]')) {
    return contents;
  }
  let next = contents;
  if (!/\bimport\s+FirebaseCore\b/.test(next)) {
    if (/\bimport\s+Expo\b/.test(next)) {
      next = next.replace(/\bimport\s+Expo\b/, 'import Expo\nimport FirebaseCore');
    } else if (/\bimport\s+UIKit\b/.test(next)) {
      next = next.replace(/\bimport\s+UIKit\b/, 'import UIKit\nimport FirebaseCore');
    } else {
      next = `import FirebaseCore\n${next}`;
    }
  }
  const anchors = [
    /(?:self\.moduleName\s*=\s*"[^"]*")/,
    /(?:factory\.startReactNative\()/,
    /(?:reactNativeFactory\?\.\s*startReactNative)/,
    /(?:return\s+super\.application\(\s*application\s*,\s*didFinishLaunchingWithOptions:\s*launchOptions\s*\))/,
    /func\s+application\s*\(\s*_?\s*application:\s*UIApplication[\s\S]*?didFinishLaunchingWithOptions[\s\S]*?\{/,
  ];
  for (const anchor of anchors) {
    const m = anchor.exec(next);
    if (!m || m.index == null) continue;
    // Insert configure on its own line immediately before the matched launch hook.
    const insertAt = m.index;
    const indent = (() => {
      const lineStart = next.lastIndexOf('\n', insertAt - 1) + 1;
      const match = /^(\s*)/.exec(next.slice(lineStart, insertAt));
      return match ? match[1] : '    ';
    })();
    return `${next.slice(0, insertAt)}${indent}FirebaseApp.configure()\n${next.slice(insertAt)}`;
  }
  WarningAggregator.addWarningIOS(
    'withFirebaseConfigure',
    'Could not insert FirebaseApp.configure() into AppDelegate.swift',
  );
  return next;
}

function withFirebaseConfigure(config) {
  return withDangerousMod(config, [
    'ios',
    async (cfg) => {
      const fileInfo = IOSConfig.Paths.getAppDelegate(cfg.modRequest.projectRoot);
      if (fileInfo.language !== 'swift') return cfg;
      const before = await fs.promises.readFile(fileInfo.path, 'utf8');
      const after = ensureConfigure(before);
      if (after !== before) await fs.promises.writeFile(fileInfo.path, after);
      return cfg;
    },
  ]);
}

module.exports = withFirebaseConfigure;
module.exports.ensureConfigure = ensureConfigure;
