#!/usr/bin/env node
/**
 * Make sure a built iOS app asks EAS Update for the production channel.
 *
 * iOS 1.0.3 (26), 1.0.4 (27) and 1.0.5 (28) were archived locally from a prebuild whose
 * Expo.plist had no EXUpdatesRequestHeaders. Without "expo-channel-name" EAS Update answers
 * HTTP 400, so those installs never download an update. EAS Build injects the channel itself;
 * local archives do not.
 *
 * This patches the generated Expo.plist after prebuild instead of setting
 * updates.requestHeaders in app.json, because that config change alters the fingerprint
 * runtime and would strand every OTA published for the current runtimes.
 *
 *   node scripts/ensure-ios-update-channel.mjs            # patch ios/.../Expo.plist (run after prebuild)
 *   node scripts/ensure-ios-update-channel.mjs --check P  # exit 1 unless P (plist, .app or .ipa) has the channel
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const CHANNEL = 'production';
const HEADERS = 'EXUpdatesRequestHeaders';

export function hasChannel(xml, channel = CHANNEL) {
  const m = new RegExp('<key>' + HEADERS + '</key>\\s*<dict>([\\s\\S]*?)</dict>').exec(xml);
  return Boolean(m && new RegExp('<key>expo-channel-name</key>\\s*<string>' + channel + '</string>').test(m[1]));
}

export function withChannel(xml, channel = CHANNEL) {
  if (hasChannel(xml, channel)) return xml;
  const block = '<key>' + HEADERS + '</key>\n\t<dict>\n\t\t<key>expo-channel-name</key>\n\t\t<string>' + channel + '</string>\n\t</dict>';
  const existing = new RegExp('<key>' + HEADERS + '</key>\\s*<dict>([\\s\\S]*?)</dict>');
  if (existing.test(xml)) {
    return xml.replace(existing, (full, inner) => {
      const cleaned = inner.replace(/<key>expo-channel-name<\/key>\s*<string>[^<]*<\/string>/, '');
      return '<key>' + HEADERS + '</key>\n\t<dict>' + cleaned.replace(/\s*$/, '') + '\n\t\t<key>expo-channel-name</key>\n\t\t<string>' + channel + '</string>\n\t</dict>';
    });
  }
  const close = xml.lastIndexOf('</dict>');
  if (close < 0) throw new Error('not an XML plist');
  return xml.slice(0, close) + '\t' + block + '\n' + xml.slice(close);
}

function asXml(file) {
  // Built apps store Expo.plist as a binary plist; plutil (macOS) turns it back into XML.
  const buf = fs.readFileSync(file);
  if (buf.subarray(0, 6).toString('latin1') !== 'bplist') return buf.toString('utf8');
  return execFileSync('plutil', ['-convert', 'xml1', '-o', '-', file], { encoding: 'utf8' });
}

function plistFromTarget(target) {
  if (target.endsWith('.ipa')) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zm-ipa-'));
    execFileSync('unzip', ['-q', '-o', target, 'Payload/*.app/Expo.plist', '-d', dir]);
    const payload = path.join(dir, 'Payload');
    const app = fs.readdirSync(payload).find((n) => n.endsWith('.app'));
    return asXml(path.join(payload, app, 'Expo.plist'));
  }
  if (target.endsWith('.app')) return asXml(path.join(target, 'Expo.plist'));
  return asXml(target);
}

function main(argv) {
  const here = path.dirname(fileURLToPath(import.meta.url));
  if (argv[0] === '--check') {
    const target = argv[1];
    if (!target) { console.error('usage: --check <Expo.plist|.app|.ipa>'); process.exit(2); }
    const ok = hasChannel(plistFromTarget(target));
    console.log((ok ? 'OK' : 'MISSING') + ' expo-channel-name=' + CHANNEL + ' in ' + target);
    process.exit(ok ? 0 : 1);
  }
  const plist = argv[0] || path.join(here, '..', 'ios', 'ZenMessage', 'Supporting', 'Expo.plist');
  if (!fs.existsSync(plist)) { console.error('Expo.plist not found at ' + plist + ' (run expo prebuild first)'); process.exit(2); }
  const before = asXml(plist);
  const after = withChannel(before);
  if (after !== before) fs.writeFileSync(plist, after);
  console.log((after === before ? 'already set: ' : 'patched: ') + plist);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv.slice(2));
