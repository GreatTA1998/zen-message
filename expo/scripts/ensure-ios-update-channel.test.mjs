import test from 'node:test';
import assert from 'node:assert/strict';
import { hasChannel, withChannel } from './ensure-ios-update-channel.mjs';

const bare = '<?xml version="1.0"?>\n<plist version="1.0">\n<dict>\n\t<key>EXUpdatesEnabled</key>\n\t<true/>\n\t<key>EXUpdatesURL</key>\n\t<string>https://u.expo.dev/x</string>\n</dict>\n</plist>\n';

test('adds the production channel when headers are missing', () => {
  assert.equal(hasChannel(bare), false);
  const next = withChannel(bare);
  assert.equal(hasChannel(next), true);
  assert.match(next, /EXUpdatesURL/);
  assert.equal(withChannel(next), next);
});

test('keeps other request headers', () => {
  const other = bare.replace('</dict>\n</plist>', '\t<key>EXUpdatesRequestHeaders</key>\n\t<dict>\n\t\t<key>expo-channel-name</key>\n\t\t<string>staging</string>\n\t</dict>\n</dict>\n</plist>');
  const next = withChannel(other);
  assert.equal(hasChannel(next), true);
  assert.doesNotMatch(next, /staging/);
});
