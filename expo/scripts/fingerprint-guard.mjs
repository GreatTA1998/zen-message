#!/usr/bin/env node
/** PR native fingerprint vs the live TestFlight runtime in native-runtime.json. */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
export const declared = (body = '') => /^NATIVE-BUILD:\s+\S/m.test(body || '');

export function decide(hash, live, body = '') {
  if (hash === live) return { ok: true, line: `fingerprint-guard PASS ${hash}` };
  const line = 'needs new TestFlight build, no OTA';
  if (declared(body)) return { ok: true, line: `${line}\nfingerprint ${hash} != live ${live}` };
  return { ok: false, line: `${line}\nfingerprint-guard FAIL: add NATIVE-BUILD: <reason>` };
}

export function iosFingerprint() {
  const cli = join(root, 'node_modules/@expo/fingerprint/bin/cli.js');
  return JSON.parse(execFileSync(process.execPath, [cli, 'fingerprint:generate', '--platform', 'ios'], {
    cwd: root, encoding: 'utf8', maxBuffer: 32e6,
  })).hash;
}

function main() {
  const live = JSON.parse(readFileSync(join(root, 'native-runtime.json'), 'utf8')).fingerprint;
  if (!process.argv.includes('--ota')) {
    // Runs for every PR, including rules-only changes that don't trigger the OTA gate.
    execFileSync(process.execPath, ['--experimental-detect-module', '--disable-warning=MODULE_TYPELESS_PACKAGE_JSON', '--test', 'src/securityRulesSyntax.test.js'], { cwd: root, stdio: 'inherit' });
  }
  const hash = iosFingerprint();
  if (process.argv.includes('--ota')) {
    if (hash !== live) {
      console.error(`eas:update FAIL: needs new TestFlight build, no OTA (${hash} != ${live})`);
      process.exit(1);
    }
    return;
  }
  const ev = process.env.GITHUB_EVENT_PATH;
  const body = ev && existsSync(ev) ? JSON.parse(readFileSync(ev, 'utf8')).pull_request?.body || '' : '';
  const result = decide(hash, live, body);
  console.log(result.line);
  if (!result.ok) process.exit(1);
}

if (process.argv[1]?.endsWith('fingerprint-guard.mjs')) main();
