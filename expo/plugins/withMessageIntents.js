const fs = require('node:fs');
const path = require('node:path');
const { withXcodeProject, withInfoPlist, WarningAggregator } = require('expo/config-plugins');
const plist = require('@expo/plist');

const INTENT_NAME = 'INSendMessageIntent';

/** Idempotently ensure NSExtension.NSExtensionAttributes.IntentsSupported contains INSendMessageIntent. */
function ensureIntentsSupported(infoPlistObj) {
  const next = { ...(infoPlistObj || {}) };
  const ext = { ...(next.NSExtension || {}) };
  const attrs = { ...(ext.NSExtensionAttributes || {}) };
  const existing = Array.isArray(attrs.IntentsSupported) ? [...attrs.IntentsSupported] : [];
  if (!existing.includes(INTENT_NAME)) existing.push(INTENT_NAME);
  attrs.IntentsSupported = existing;
  ext.NSExtensionAttributes = attrs;
  next.NSExtension = ext;
  return next;
}

/**
 * Idempotently patch expo-share-intent's ShareViewController.swift to import Intents and forward
 * INSendMessageIntent.conversationIdentifier as `&conversationId=...` on the host-app redirect URL.
 */
function ensureConversationIdRedirect(source) {
  let next = String(source || '');
  if (!/\bimport\s+Intents\b/.test(next)) {
    if (/\bimport\s+UIKit\b/.test(next)) {
      next = next.replace(/\bimport\s+UIKit\b/, 'import UIKit\nimport Intents');
    } else {
      next = `import Intents\n${next}`;
    }
  }
  if (next.includes('conversationId=')) return next;

  const target = 'let url = URL(string: "\\(shareProtocol)://dataUrl=\\(sharedKey)?nonce=\\(nonce)#\\(type)")!';
  const replacement = [
    'let conversationId = (self.extensionContext?.intent as? INSendMessageIntent)?.conversationIdentifier',
    '    let convQuery = conversationId.flatMap { $0.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) }.map { "&conversationId=\\($0)" } ?? ""',
    '    let url = URL(string: "\\(shareProtocol)://dataUrl=\\(sharedKey)?nonce=\\(nonce)\\(convQuery)#\\(type)")!',
  ].join('\n');

  if (next.includes(target)) {
    return next.replace(target, replacement);
  }
  WarningAggregator.addWarningIOS(
    'withMessageIntents',
    'Could not patch redirectToHostApp in ShareViewController.swift to forward conversationIdentifier',
  );
  return next;
}

function withMessageIntents(config, options = {}) {
  const extName = String(options.iosShareExtensionName || 'ShareExtension').replace(/[^a-zA-Z0-9]/g, '') || 'ShareExtension';

  // Main app Info.plist: declare INSendMessageIntent in NSUserActivityTypes (recommended by Apple for Share Sheet suggestions).
  config = withInfoPlist(config, (cfg) => {
    const types = Array.isArray(cfg.modResults.NSUserActivityTypes) ? [...cfg.modResults.NSUserActivityTypes] : [];
    if (!types.includes(INTENT_NAME)) types.push(INTENT_NAME);
    cfg.modResults.NSUserActivityTypes = types;
    return cfg;
  });

  // Share Extension target files are written during expo-share-intent's withXcodeProject mod, so run after it in withXcodeProject.
  config = withXcodeProject(config, async (cfg) => {
      const extDir = path.join(cfg.modRequest.platformProjectRoot, extName);
      const plistPath = path.join(extDir, 'ShareExtension-Info.plist');
      const swiftPath = path.join(extDir, 'ShareViewController.swift');

      if (fs.existsSync(plistPath)) {
        const raw = await fs.promises.readFile(plistPath, 'utf8');
        const parsed = plist.default ? plist.default.parse(raw) : plist.parse(raw);
        const updated = ensureIntentsSupported(parsed);
        const built = plist.default ? plist.default.build(updated) : plist.build(updated);
        if (built !== raw) await fs.promises.writeFile(plistPath, built, 'utf8');
      } else {
        WarningAggregator.addWarningIOS('withMessageIntents', `ShareExtension-Info.plist not found at ${plistPath}`);
      }

      if (fs.existsSync(swiftPath)) {
        const before = await fs.promises.readFile(swiftPath, 'utf8');
        const after = ensureConversationIdRedirect(before);
        if (after !== before) await fs.promises.writeFile(swiftPath, after, 'utf8');
      } else {
        WarningAggregator.addWarningIOS('withMessageIntents', `ShareViewController.swift not found at ${swiftPath}`);
      }

      return cfg;
  });

  return config;
}

module.exports = withMessageIntents;
module.exports.ensureIntentsSupported = ensureIntentsSupported;
module.exports.ensureConversationIdRedirect = ensureConversationIdRedirect;
