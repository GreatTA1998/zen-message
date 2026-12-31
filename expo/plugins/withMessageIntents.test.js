import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { ensureIntentsSupported, ensureConversationIdRedirect } = require('./withMessageIntents.js');

test('ensureIntentsSupported adds INSendMessageIntent idempotently while keeping activation rules', () => {
  const initial = {
    NSExtension: {
      NSExtensionAttributes: {
        NSExtensionActivationRule: { NSExtensionActivationSupportsImageWithMaxCount: 5 },
      },
    },
  };
  const once = ensureIntentsSupported(initial);
  assert.deepEqual(once.NSExtension.NSExtensionAttributes.IntentsSupported, ['INSendMessageIntent']);
  assert.equal(once.NSExtension.NSExtensionAttributes.NSExtensionActivationRule.NSExtensionActivationSupportsImageWithMaxCount, 5);
  const twice = ensureIntentsSupported(once);
  assert.deepEqual(twice.NSExtension.NSExtensionAttributes.IntentsSupported, ['INSendMessageIntent']);
});

test('ensureConversationIdRedirect injects import Intents and forwards conversationIdentifier idempotently', () => {
  const sample = `import UIKit
class ShareViewController: UIViewController {
  private func redirectToHostApp(type: RedirectType) {
    let nonce = UUID().uuidString
    let url = URL(string: "\\(shareProtocol)://dataUrl=\\(sharedKey)?nonce=\\(nonce)#\\(type)")!
  }
}
`;
  const once = ensureConversationIdRedirect(sample);
  assert.match(once, /import Intents/);
  assert.match(once, /INSendMessageIntent/);
  assert.match(once, /&conversationId=/);
  const twice = ensureConversationIdRedirect(once);
  assert.equal(twice, once);
});
