#!/usr/bin/env node
/** Mac gate preflight and fingerprint-keyed simulator app. No local xcodebuild unless forced. */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { iosFingerprint } from './fingerprint-guard.mjs';

const MIN_FREE = 20 * 1024 ** 3;

export function preflight({ load1, cpus, freeBytes, maxLoad = cpus, minFree = MIN_FREE }) {
  if (!(load1 <= maxLoad)) return `load average ${load1} is above ${maxLoad}`;
  if (freeBytes < minFree) return `free disk ${Math.floor(freeBytes / 1024 ** 3)}G is under 20G`;
  return null;
}

function host() {
  const load1 = Number(String(execFileSync('sysctl', ['-n', 'vm.loadavg'], { encoding: 'utf8' })).match(/[\d.]+/)[0]);
  const cpus = Number(execFileSync('sysctl', ['-n', 'hw.ncpu'], { encoding: 'utf8' }));
  const freeBytes = Number(execFileSync('df', ['-Pk', homedir()], { encoding: 'utf8' }).trim().split('\n').pop().split(/\s+/)[3]) * 1024;
  return { load1, cpus, freeBytes, maxLoad: Number(process.env.SIM_GATE_MAX_LOAD || cpus) };
}

function cacheApp(fp) {
  return join(homedir(), 'Library/Caches/zen-message/sim-apps', fp, 'ZenMessage.app');
}

function download(fp, dir) {
  const listed = JSON.parse(execFileSync('npx', ['eas-cli', 'build:list', '--platform', 'ios', '--simulator', '--status', 'finished', '--fingerprint-hash', fp, '--limit', '1', '--json', '--non-interactive'], { encoding: 'utf8' }));
  const url = listed[0]?.artifacts?.applicationArchiveUrl || listed[0]?.artifacts?.buildUrl;
  if (!url) throw new Error(`no finished EAS simulator build for fingerprint ${fp}`);
  mkdirSync(dir, { recursive: true });
  const tar = join(dir, 'app.tar.gz');
  execFileSync('curl', ['-fsSL', '-o', tar, url]);
  execFileSync('tar', ['-xzf', tar, '-C', dir]);
  rmSync(tar);
  const app = readdirSync(dir).find((name) => name.endsWith('.app'));
  if (!app) throw new Error(`EAS archive for ${fp} has no .app`);
  return join(dir, app);
}

function main() {
  const why = preflight(host());
  if (why) { console.error(`sim:gate FAIL: ${why}`); process.exit(1); }
  if (!process.argv.includes('--app')) return;
  if (process.env.SIM_GATE_FORCE_LOCAL === '1') {
    const forced = process.env.SIM_GATE_DEBUG_APP;
    if (!forced || !existsSync(forced)) throw new Error('SIM_GATE_FORCE_LOCAL=1 needs SIM_GATE_DEBUG_APP');
    console.log(forced);
    return;
  }
  const fp = iosFingerprint();
  const app = cacheApp(fp);
  if (!existsSync(app)) download(fp, join(app, '..'));
  if (!existsSync(app)) throw new Error(`cached simulator app missing for ${fp}`);
  console.error(`sim:gate: app ${app}`);
  console.log(app);
}

if (process.argv[1]?.endsWith('gate-cost.mjs')) {
  try { main(); } catch (err) { console.error(`sim:gate FAIL: ${err.message}`); process.exit(1); }
}
