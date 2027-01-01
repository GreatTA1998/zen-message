#!/usr/bin/env node
/**
 * Admin view of device telemetry.
 *
 *   node scripts/device-status.mjs [--hours 24] [--json]
 *
 * Prints every install in deviceStatus, newest first, and flags installs that are not on the latest
 * update published for their runtime + platform + channel. Then summarizes clientErrors from the
 * last N hours (default 24) by update and runtime.
 *
 * Credentials (first that works):
 *   GOOGLE_APPLICATION_CREDENTIALS / FIREBASE_SERVICE_ACCOUNT  service account JSON
 *   FIREBASE_TOKEN or the local `firebase login` session       (used on Elton's Mac)
 * Project: project-z-e00fd.
 */
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { readFileSync, existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const require = createRequire(import.meta.url);
const PROJECT = process.env.ZEN_FIREBASE_PROJECT || 'project-z-e00fd';
const args = process.argv.slice(2);
const hours = Number(args[args.indexOf('--hours') + 1]) || 24;
const asJson = args.includes('--json');

async function adminDb() {
  let admin;
  try { admin = require('firebase-admin'); } catch { return null; }
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
  const path = process.env.GOOGLE_APPLICATION_CREDENTIALS;
  let cred = null;
  try {
    if (raw) cred = admin.credential.cert(JSON.parse(raw));
    else if (path && existsSync(path)) cred = admin.credential.cert(JSON.parse(readFileSync(path, 'utf8')));
  } catch { cred = null; }
  if (!cred) return null;
  const app = admin.initializeApp({ credential: cred, projectId: PROJECT });
  return admin.firestore(app);
}

async function readCollectionAdmin(db, name) {
  const snap = await db.collection(name).get();
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

/** OAuth access token from FIREBASE_TOKEN or the firebase-tools login on this machine. */
async function userAccessToken() {
  if (process.env.GOOGLE_OAUTH_ACCESS_TOKEN) return process.env.GOOGLE_OAUTH_ACCESS_TOKEN;
  const candidates = [
    join(homedir(), '.config/configstore/firebase-tools.json'),
    ...(() => { try { return [require.resolve('firebase-tools/package.json')]; } catch { return []; } })(),
  ];
  let auth;
  for (const p of candidates) {
    try {
      if (p.endsWith('package.json')) auth = require(join(p, '..', 'lib/auth.js'));
      else if (existsSync(p)) {
        const root = execFileSync('npm', ['root', '-g'], { encoding: 'utf8' }).trim();
        auth = require(join(root, 'firebase-tools/lib/auth.js'));
      }
      if (auth) break;
    } catch { /* next */ }
  }
  if (!auth?.getAccessToken && !auth?.getGlobalDefaultAccount) return null;
  const account = auth.getGlobalDefaultAccount?.();
  const refresh = process.env.FIREBASE_TOKEN || account?.tokens?.refresh_token;
  if (!refresh) return null;
  const tok = await auth.getAccessToken(refresh, []);
  return tok?.access_token || null;
}

function decode(v) {
  if (v == null) return null;
  if ('stringValue' in v) return v.stringValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return v.doubleValue;
  if ('booleanValue' in v) return v.booleanValue;
  if ('timestampValue' in v) return v.timestampValue;
  if ('nullValue' in v) return null;
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(decode);
  if ('mapValue' in v) return Object.fromEntries(Object.entries(v.mapValue.fields || {}).map(([k, x]) => [k, decode(x)]));
  return null;
}

async function readCollectionRest(token, name) {
  const out = [];
  let pageToken = '';
  do {
    const url = new URL(`https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents/${name}`);
    url.searchParams.set('pageSize', '300');
    if (pageToken) url.searchParams.set('pageToken', pageToken);
    const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
    if (!res.ok) throw new Error(`Firestore ${name}: HTTP ${res.status} ${(await res.text()).slice(0, 200)}`);
    const body = await res.json();
    for (const d of body.documents || []) {
      out.push({ id: d.name.split('/').pop(), ...Object.fromEntries(Object.entries(d.fields || {}).map(([k, v]) => [k, decode(v)])) });
    }
    pageToken = body.nextPageToken || '';
  } while (pageToken);
  return out;
}

/** Channel name -> branch name, for channels whose branch is named differently. Empty if unavailable. */
async function channelBranchMap() {
  const out = new Map();
  try {
    const cwd = new URL('../', import.meta.url).pathname;
    const txt = execFileSync('npx', ['-y', 'eas-cli@latest', 'channel:list', '--json', '--non-interactive'], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    const parsed = JSON.parse(txt);
    for (const c of Array.isArray(parsed) ? parsed : parsed.currentPage || []) {
      const branches = (c.branchMapping && JSON.parse(c.branchMapping).data || []).map((m) => m.branchId);
      const names = (c.updateBranches || []).filter((b) => !branches.length || branches.includes(b.id)).map((b) => b.name);
      if (c.name && names.length === 1) out.set(c.name, names[0]);
    }
  } catch { /* assume channel name == branch name */ }
  return out;
}

async function latestUpdates() {
  // Latest update per runtime|platform|branch from EAS (needs EXPO_TOKEN or eas login).
  // Returns null when EAS cannot be queried, so callers don't mistake that for "nothing published".
  const map = new Map();
  try {
    // This script lives in expo/scripts, so the Expo project root is the parent directory.
    const cwd = new URL('../', import.meta.url).pathname;
    for (let offset = 0; offset < 150; offset += 50) {
      const txt = execFileSync('npx', ['-y', 'eas-cli@latest', 'update:list', '--all', '--json', '--non-interactive', '--limit', '50', '--offset', String(offset)], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
      const page = JSON.parse(txt).currentPage || [];
      for (const u of page) {
        // A rollback-to-embedded is still the latest thing published for that runtime.
        // `platforms` is a comma-separated list ("ios" or "ios, android").
        for (const platform of String(u.platforms || '').split(',').map((p) => p.trim()).filter(Boolean)) {
          const key = `${u.runtimeVersion}|${platform}|${u.branch}`;
          if (!map.has(key)) map.set(key, { group: u.group, rollback: Boolean(u.isRollBackToEmbedded), ids: [], createdAt: 0 });
        }
      }
      if (page.length < 50) break;
    }
    for (const top of map.values()) {
      if (top.rollback) { top.ids = ['embedded']; continue; }
      try {
        const txt = execFileSync('npx', ['-y', 'eas-cli@latest', 'update:view', top.group, '--json'], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
        const ups = JSON.parse(txt);
        top.ids = ups.map((u) => String(u.id).toLowerCase());
        top.createdAt = Math.max(...ups.map((u) => +new Date(u.createdAt)));
      } catch { /* leave empty */ }
    }
  } catch { return null; }
  return map;
}

function staleError(d) {
  const at = d.lastError?.at ? +new Date(d.lastError.at) : NaN;
  const since = d.updateCreatedAt ? +new Date(d.updateCreatedAt) : NaN;
  return Number.isFinite(at) && Number.isFinite(since) && at < since;
}

const ts = (v) => (v && typeof v.toDate === 'function' ? v.toDate() : v ? new Date(v) : null);
const fmt = (v) => {
  const d = ts(v);
  return d && !Number.isNaN(+d) ? d.toLocaleString('en-GB', { timeZone: 'Asia/Taipei', month: 'short', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }) : '—';
};
const short = (v, n = 8) => (v ? String(v).slice(0, n) : '—');

function table(rows, cols) {
  const widths = cols.map((c) => Math.max(c.length, ...rows.map((r) => String(r[c] ?? '').length)));
  const line = (r) => cols.map((c, i) => String(r[c] ?? '').padEnd(widths[i])).join('  ');
  return [line(Object.fromEntries(cols.map((c) => [c, c]))), widths.map((w) => '-'.repeat(w)).join('  '), ...rows.map(line)].join('\n');
}

async function main() {
  const db = await adminDb();
  let devices, errors, via;
  if (db) {
    via = 'service account';
    [devices, errors] = await Promise.all([readCollectionAdmin(db, 'deviceStatus'), readCollectionAdmin(db, 'clientErrors')]);
  } else {
    const token = await userAccessToken();
    if (!token) {
      console.error('No credentials: set FIREBASE_SERVICE_ACCOUNT / GOOGLE_APPLICATION_CREDENTIALS, or run firebase login.');
      process.exit(2);
    }
    via = 'firebase login';
    [devices, errors] = await Promise.all([readCollectionRest(token, 'deviceStatus'), readCollectionRest(token, 'clientErrors')]);
  }
  const latest = await latestUpdates();
  const channelBranches = await channelBranchMap();
  devices.sort((a, b) => (+ts(b.lastSeen) || 0) - (+ts(a.lastSeen) || 0));
  const rows = devices.map((d) => {
    const channel = d.channel || null;
    let flag = '';
    if (d.platform === 'web') flag = 'web';
    else if (!channel) flag = 'NO CHANNEL: binary cannot fetch updates';
    else if (!latest) flag = 'update lookup failed';
    else {
      // Devices report their channel; updates live on the branch that channel points to.
      const branch = channelBranches.get(channel) || channel;
      const top = latest.get(`${d.runtimeVersion}|${d.platform}|${branch}`);
      if (!top) flag = 'no published update';
      else if (top.rollback) flag = d.isEmbeddedLaunch ? 'ok' : 'BEHIND (rolled back to built-in)';
      else if (top.ids.some((id) => id === String(d.updateId || '').toLowerCase())) flag = 'ok';
      else {
        const mine = d.updateCreatedAt ? +new Date(d.updateCreatedAt) : 0;
        // expo-updates only loads an update newer than the running one, so a built-in bundle newer
        // than the latest publish is the correct state, not a stale one.
        if (mine && mine >= top.createdAt) flag = d.isEmbeddedLaunch ? 'ok (built-in newer than latest update)' : 'ok';
        else flag = `BEHIND (latest ${short(top.ids[0])}${d.isEmbeddedLaunch ? ', on built-in' : ''})`;
      }
    }
    return {
      lastSeen: fmt(d.lastSeen), uid: d.uid, install: short(d.installId, 6), platform: d.platform,
      os: d.osVersion || '—', model: d.deviceModel || '—',
      build: `${d.appVersion || '—'} (${d.buildVersion || '—'})`,
      runtime: short(d.runtimeVersion), channel: channel || (d.platform === 'web' ? 'web' : 'NONE'),
      update: (d.isEmbeddedLaunch ? 'built-in ' : '') + short(d.updateId),
      published: fmt(d.updateCreatedAt),
      // Older app versions report expo-updates log errors from before the running update existed.
      lastError: d.lastError && !staleError(d) ? short(d.lastError.code || d.lastError.message, 28) : '—',
      flag,
    };
  });

  const since = Date.now() - hours * 3600 * 1000;
  const recent = errors.filter((e) => (+ts(e.createdAt) || 0) >= since);
  const groups = new Map();
  for (const e of recent) {
    const key = `${e.runtimeVersion || '—'}|${e.platform}|${e.isEmbeddedLaunch ? 'built-in' : e.updateId || '—'}|${e.signature || e.message}`;
    const g = groups.get(key) || { runtime: short(e.runtimeVersion), platform: e.platform, update: e.isEmbeddedLaunch ? 'built-in' : short(e.updateId), count: 0, devices: new Set(), kind: e.kind, message: short(e.message, 70), last: 0 };
    g.count += 1;
    g.devices.add(e.installId);
    g.last = Math.max(g.last, +ts(e.createdAt) || 0);
    groups.set(key, g);
  }
  const errRows = [...groups.values()].sort((a, b) => b.count - a.count).map((g) => ({ ...g, devices: g.devices.size, last: fmt(g.last) }));

  if (asJson) {
    console.log(JSON.stringify({ devices: rows, errors: errRows }, null, 2));
    return;
  }
  console.log(`Devices (${rows.length}) via ${via}, times Asia/Taipei\n`);
  console.log(rows.length ? table(rows, ['lastSeen', 'uid', 'install', 'platform', 'os', 'model', 'build', 'runtime', 'channel', 'update', 'published', 'lastError', 'flag']) : '(no device reports yet)');
  console.log(`\nJS errors, last ${hours}h: ${recent.length} report(s), ${errRows.length} group(s)\n`);
  console.log(errRows.length ? table(errRows, ['runtime', 'platform', 'update', 'kind', 'count', 'devices', 'last', 'message']) : '(none)');
}

main().catch((e) => { console.error(e.message || e); process.exit(1); });
