#!/usr/bin/env node
/**
 * Record published EAS updates in Firestore appUpdates/{groupId}, the source for
 * "Update history" in the profile menu.
 *
 * Run from expo/:
 *   node scripts/record-app-update.mjs --sync [--days 14] [--branch production] [--dry-run]
 *   node scripts/record-app-update.mjs --backfill [--days 14] [--branch production] [--dry-run]
 *   node scripts/record-app-update.mjs --from-publish <eas-update --json output file> [--github]
 *
 * The "Sync app update history" GitHub Actions workflow runs this centrally,
 * independently of the publishing machine. To trigger it manually:
 *   gh workflow run sync-app-updates.yml --repo GreatTA1998/zen-message --ref main
 *
 * On Elton's Mac, run --sync from expo/ after signing in with "firebase login".
 * The script finds firebase-tools even when npm and firebase use different Node
 * installations. It reads EAS through EXPO_TOKEN, or through the local EAS CLI login.
 *
 * One doc per update group:
 *   { groupId, message, runtimeVersion, branch, platforms: ['ios'|'android'],
 *     updateIds: { ios?, android? }, gitCommit, createdAt, rollBackToEmbedded, recordedAt }
 *
 * Credentials (admin only; clients can never write appUpdates):
 *   FIREBASE_UPDATE_HISTORY_KEY, GOOGLE_APPLICATION_CREDENTIALS or
 *   FIREBASE_SERVICE_ACCOUNT for project-z-e00fd, else
 *   FIREBASE_TOKEN or the local firebase-tools login.
 * With --soft (used by eas-update.sh) any failure only prints a warning and exits 0.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, existsSync, realpathSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, dirname, delimiter } from 'node:path';
import { createRequire } from 'node:module';
import { createSign } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';

const require = createRequire(import.meta.url);
const PROJECT = 'project-z-e00fd';
const EAS_PROJECT = 'e3fc4578-dcc0-44a6-a242-23af1e9e637f';
const COLLECTION = 'appUpdates';
const DATABASE = 'projects/' + PROJECT + '/databases/(default)';
const DOCUMENTS = 'https://firestore.googleapis.com/v1/' + DATABASE + '/documents';
const args = process.argv.slice(2);
const opt = (name, fallback) => { const i = args.indexOf(name); return i >= 0 && args[i + 1] ? args[i + 1] : fallback; };
const soft = args.includes('--soft');
const dryRun = args.includes('--dry-run');

async function request(url, options = {}) {
  for (let attempt = 0; ; attempt++) {
    try {
      const res = await fetch(url, { ...options, signal: AbortSignal.timeout(30000) });
      if (attempt < 3 && (res.status === 429 || res.status >= 500)) {
        await res.arrayBuffer();
        await sleep(1000 * 2 ** attempt);
        continue;
      }
      return res;
    } catch (err) {
      if (attempt >= 3) throw err;
      await sleep(1000 * 2 ** attempt);
    }
  }
}

function titleFromManifest(fragment) {
  try { return JSON.parse(fragment)?.extra?.expoClient?.extra?.updateTitle || null; } catch { return null; }
}

/** Platform updates of one group (from EAS API, eas update --json or eas update:view) -> one history doc. */
export function historyDoc(updates) {
  const list = (Array.isArray(updates) ? updates : [updates]).filter(Boolean);
  if (!list.length) return null;
  const first = list[0];
  const updateIds = {};
  for (const u of list) if (u.platform && u.id) updateIds[u.platform] = String(u.id).toLowerCase();
  const created = list.map((u) => +new Date(u.createdAt)).filter(Number.isFinite);
  return {
    groupId: String(first.group),
    message: String(list.map((u) => titleFromManifest(u.manifestFragment)).find(Boolean) || first.message || '').slice(0, 200),
    runtimeVersion: String(first.runtimeVersion || ''),
    branch: String(first.branch || ''),
    platforms: Object.keys(updateIds).sort(),
    updateIds,
    gitCommit: first.gitCommitHash || null,
    createdAt: new Date(created.length ? Math.min(...created) : Date.now()).toISOString(),
    rollBackToEmbedded: list.some((u) => u.isRollBackToEmbedded),
  };
}

function serviceAccount() {
  for (const raw of [
    process.env.FIREBASE_UPDATE_HISTORY_KEY,
    process.env.GOOGLE_APPLICATION_CREDENTIALS && existsSync(process.env.GOOGLE_APPLICATION_CREDENTIALS) ? readFileSync(process.env.GOOGLE_APPLICATION_CREDENTIALS, 'utf8') : null,
    process.env.FIREBASE_SERVICE_ACCOUNT,
  ]) {
    try {
      const cred = raw && JSON.parse(raw);
      // Ignore credentials for other projects rather than fail.
      if (cred?.project_id === PROJECT && cred.private_key) return cred;
    } catch { /* ignore */ }
  }
  return null;
}

function firebaseModules() {
  const candidates = new Set();
  const addRoot = (root) => candidates.add(join(root, 'firebase-tools/lib/auth.js'));
  for (const dir of (process.env.PATH || '').split(delimiter).filter(Boolean)) {
    // npm and firebase may come from different Node installations (for example Homebrew and nvm).
    try {
      const real = realpathSync(join(dir, 'firebase'));
      if (real.endsWith(join('firebase-tools', 'lib', 'bin', 'firebase.js'))) {
        candidates.add(join(dirname(real), '..', 'auth.js'));
      }
    } catch { /* no firebase executable here */ }
    addRoot(join(dirname(dir), 'lib/node_modules'));
    addRoot(join(dir, 'node_modules'));
  }
  try { candidates.add(require.resolve('firebase-tools/lib/auth.js')); } catch { /* not a local dependency */ }
  addRoot(join(dirname(process.execPath), '../lib/node_modules'));
  const nvm = join(process.env.NVM_DIR || join(homedir(), '.nvm'), 'versions/node');
  try {
    for (const version of readdirSync(nvm).sort().reverse()) addRoot(join(nvm, version, 'lib/node_modules'));
  } catch { /* no nvm */ }
  addRoot('/opt/homebrew/lib/node_modules');
  addRoot('/usr/local/lib/node_modules');
  try {
    addRoot(execFileSync('npm', ['root', '-g'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 10000 }).trim());
  } catch { /* no npm */ }
  return [...candidates].filter((p) => existsSync(p));
}

async function firebaseLoginToken() {
  const config = join(process.env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'configstore/firebase-tools.json');
  if (!process.env.FIREBASE_TOKEN && !existsSync(config)) return null;
  for (const p of firebaseModules()) {
    let auth;
    try { auth = require(p); } catch { continue; }
    const accounts = [auth.getGlobalDefaultAccount?.(), ...(auth.getAdditionalAccounts?.() || [])].filter(Boolean);
    const refreshes = process.env.FIREBASE_TOKEN
      ? [process.env.FIREBASE_TOKEN]
      : [...new Set(accounts.map((a) => a.tokens?.refresh_token).filter(Boolean))];
    for (const refresh of refreshes) {
      try {
        const tok = await auth.getAccessToken(refresh, []);
        if (!tok?.access_token) continue;
        if (refreshes.length > 1) {
          // Multiple signed-in accounts: choose one that can access this project.
          const res = await request(DOCUMENTS + '/' + COLLECTION + '?pageSize=1', {
            headers: { Authorization: 'Bearer ' + tok.access_token },
          });
          if (res.status === 401 || res.status === 403) continue;
          if (!res.ok) throw new Error('Firestore read: HTTP ' + res.status);
        }
        return tok.access_token;
      } catch (err) {
        console.error('warning: Firebase login could not provide access: ' + (err?.message || err));
      }
    }
  }
  return null;
}

async function bearer() {
  const cred = serviceAccount();
  if (cred) {
    // Sign a service-account assertion directly, so CI needs no npm install.
    const b64 = (v) => Buffer.from(JSON.stringify(v)).toString('base64url');
    const now = Math.floor(Date.now() / 1000);
    const unsigned = b64({ alg: 'RS256', typ: 'JWT' }) + '.' + b64({
      iss: cred.client_email, scope: 'https://www.googleapis.com/auth/datastore',
      aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600,
    });
    const signature = createSign('RSA-SHA256').update(unsigned).sign(cred.private_key, 'base64url');
    const res = await request('https://oauth2.googleapis.com/token', {
      method: 'POST',
      body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: unsigned + '.' + signature }),
    });
    if (!res.ok) throw new Error('service account authentication: HTTP ' + res.status);
    const token = (await res.json()).access_token;
    if (!token) throw new Error('service account authentication returned no access token');
    return token;
  }
  if (args.includes('--central')) throw new Error('GitHub Actions secret FIREBASE_UPDATE_HISTORY_KEY is missing or is not for ' + PROJECT);
  if (process.env.GOOGLE_OAUTH_ACCESS_TOKEN) return process.env.GOOGLE_OAUTH_ACCESS_TOKEN;
  return firebaseLoginToken();
}

const enc = (v) => {
  if (v == null) return { nullValue: null };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(enc) } };
  if (typeof v === 'object') return { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, enc(x)])) } };
  return { stringValue: String(v) };
};

function headers(token) {
  return { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' };
}

async function existingIds(token, docs) {
  const ids = new Set();
  for (let i = 0; i < docs.length; i += 100) {
    const batch = docs.slice(i, i + 100);
    const res = await request(DOCUMENTS + ':batchGet', {
      method: 'POST',
      headers: headers(token),
      body: JSON.stringify({
        documents: batch.map((d) => DATABASE + '/documents/' + COLLECTION + '/' + d.groupId),
        mask: { fieldPaths: ['groupId'] },
      }),
    });
    if (!res.ok) throw new Error('Firestore read: HTTP ' + res.status + ' ' + (await res.text()).slice(0, 200));
    for (const row of await res.json()) if (row.found) ids.add(row.found.name.split('/').pop());
  }
  return ids;
}

async function writeDoc(token, d, createOnly = false) {
  const fields = {
    groupId: enc(d.groupId), message: enc(d.message), runtimeVersion: enc(d.runtimeVersion), branch: enc(d.branch),
    platforms: enc(d.platforms), updateIds: enc(d.updateIds), gitCommit: enc(d.gitCommit),
    createdAt: { timestampValue: d.createdAt }, rollBackToEmbedded: enc(d.rollBackToEmbedded),
    recordedAt: { timestampValue: new Date().toISOString() },
  };
  const url = DOCUMENTS + '/' + COLLECTION + '/' + encodeURIComponent(d.groupId) + (createOnly ? '?currentDocument.exists=false' : '');
  const res = await request(url, { method: 'PATCH', headers: headers(token), body: JSON.stringify({ fields }) });
  if (res.ok) return true;
  // Another sync, or a retry after a successful request, may already have created it.
  if (createOnly && (res.status === 409 || res.status === 412 || res.status === 400)) {
    if ((await existingIds(token, [d])).has(d.groupId)) return false;
  }
  throw new Error('Firestore write ' + d.groupId + ': HTTP ' + res.status);
}

export async function collectFromApi({ branch, since, query = easQuery }) {
  const docs = new Map();
  const limit = 50;
  for (let offset = 0; ; offset += limit) {
    const page = await query(branch, offset, limit);
    for (const group of page) {
      const doc = historyDoc(group.map((u) => ({
        ...u,
        branch: u.branch?.name ?? u.branch,
        runtimeVersion: u.runtime?.version ?? u.runtimeVersion,
      })));
      if (doc && +new Date(doc.createdAt) >= since) docs.set(doc.groupId, doc);
    }
    const allOlder = page.length > 0 && page.every((group) => group.length > 0 && group.every((u) => +new Date(u.createdAt) < since));
    if (page.length < limit || allOlder) break;
  }
  return [...docs.values()];
}

function easHeaders() {
  if (process.env.EXPO_TOKEN) return { Authorization: 'Bearer ' + process.env.EXPO_TOKEN };
  if (args.includes('--central')) throw new Error('GitHub Actions secret EXPO_TOKEN is missing');
  try {
    const state = JSON.parse(readFileSync(join(homedir(), '.expo/state.json'), 'utf8'));
    if (state.auth?.sessionSecret) return { 'expo-session': state.auth.sessionSecret };
  } catch { /* no local Expo login */ }
  return null;
}

async function easQuery(branch, offset, limit) {
  const query = 'query($app: String!, $branch: String!, $offset: Int!, $limit: Int!) { app { byId(appId: $app) { updateBranchByName(name: $branch) { updateGroups(offset: $offset, limit: $limit) { id group createdAt message platform runtime { version } branch { name } gitCommitHash isRollBackToEmbedded manifestFragment } } } } }';
  const auth = easHeaders();
  if (!auth) throw new Error('EAS credentials missing (set EXPO_TOKEN or run npx eas-cli login)');
  const res = await request('https://api.expo.dev/graphql', {
    method: 'POST',
    headers: { ...auth, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query, variables: { app: EAS_PROJECT, branch, offset, limit } }),
  });
  if (!res.ok) throw new Error('EAS read: HTTP ' + res.status);
  const data = await res.json();
  if (data.errors?.length) throw new Error('EAS read: ' + data.errors.map((e) => e.message).join('; '));
  const groups = data.data?.app?.byId?.updateBranchByName?.updateGroups;
  if (!Array.isArray(groups)) throw new Error('EAS branch not found: ' + branch);
  return groups;
}

async function collectBackfill() {
  const days = Number(opt('--days', '14'));
  if (!Number.isFinite(days) || days <= 0) throw new Error('--days must be a positive number');
  const since = Date.now() - days * 86400e3;
  const triggerBranch = args.includes('--central') && process.env.GITHUB_REF === 'refs/heads/automation/sync-app-updates'
    ? process.env.TRIGGER_MESSAGE?.match(/^Branch: (.+)$/m)?.[1]?.trim()
    : null;
  const branch = triggerBranch || opt('--branch', 'production');
  return collectFromApi({ branch, since });
}

function pushSyncTrigger(doc) {
  const cwd = fileURLToPath(new URL('../', import.meta.url));
  const env = { ...process.env, GIT_TERMINAL_PROMPT: '0' };
  const askpass = '/home/box/.config/zen-git-askpass';
  if (!env.GIT_ASKPASS && existsSync(askpass)) env.GIT_ASKPASS = askpass;
  const git = (argv, extraEnv = {}) => execFileSync('git', argv, {
    cwd, env: { ...env, ...extraEnv }, encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'], timeout: 20000,
  }).trim();
  const ref = 'refs/heads/automation/sync-app-updates';
  const remote = 'https://github.com/GreatTA1998/zen-message.git';
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      git(['fetch', '--no-tags', remote, 'refs/heads/main']);
      const main = git(['rev-parse', 'FETCH_HEAD']);
      let parent = main;
      if (git(['ls-remote', remote, ref])) {
        git(['fetch', '--no-tags', remote, ref]);
        parent = git(['rev-parse', 'FETCH_HEAD']);
      }
      const tree = git(['rev-parse', main + '^{tree}']);
      const branch = String(doc.branch || 'production').replace(/[\r\n]/g, '');
      const commit = git([
        'commit-tree', tree, '-p', parent,
        '-m', 'Sync app update history', '-m', 'Branch: ' + branch,
      ], {
        GIT_AUTHOR_NAME: 'Zen Message update history',
        GIT_AUTHOR_EMAIL: 'update-history@localhost',
        GIT_COMMITTER_NAME: 'Zen Message update history',
        GIT_COMMITTER_EMAIL: 'update-history@localhost',
      });
      git(['push', remote, commit + ':' + ref]);
      return;
    } catch (err) {
      if (attempt === 2) throw err;
    }
  }
}

function dispatchSync(doc) {
  try {
    execFileSync('gh', [
      'workflow', 'run', 'sync-app-updates.yml',
      '--repo', 'GreatTA1998/zen-message', '--ref', 'main',
      '-f', 'branch=' + (doc.branch || 'production'),
    ], {
      cwd: fileURLToPath(new URL('../', import.meta.url)),
      stdio: ['ignore', 'pipe', 'pipe'], timeout: 15000,
    });
  } catch {
    // The usual publishing token can push branches but cannot dispatch workflows.
    pushSyncTrigger(doc);
  }
}

async function main() {
  if (args.includes('--help') || args.includes('-h')) {
    console.log('Usage: node scripts/record-app-update.mjs --sync [--days 14] [--branch production] [--dry-run]\n'
      + '       node scripts/record-app-update.mjs --backfill [--days 14] [--branch production] [--dry-run]\n'
      + '       node scripts/record-app-update.mjs --from-publish <file> [--github] [--soft]\n'
      + 'On Elton\'s Mac, --sync uses the existing firebase login. Trigger central sync anytime with:\n'
      + 'gh workflow run sync-app-updates.yml --repo GreatTA1998/zen-message --ref main');
    return;
  }
  const publishFile = opt('--from-publish', null);
  if (publishFile) {
    const doc = historyDoc(JSON.parse(readFileSync(publishFile, 'utf8')));
    if (!doc) return;
    if (dryRun) {
      console.log(JSON.stringify(doc, null, 2));
      return;
    }
    if (args.includes('--github')) {
      try {
        dispatchSync(doc);
        console.log('update history: GitHub Actions sync requested');
        return;
      } catch {
        console.error('warning: could not trigger GitHub Actions update history sync; trying local credentials');
      }
    }
    const token = await bearer();
    if (!token) throw new Error('no admin credentials for ' + PROJECT + '; the scheduled GitHub Actions workflow will sync this update');
    const written = await writeDoc(token, doc);
    console.log('update history: recorded ' + (written ? 1 : 0) + ' update group(s)');
    return;
  }

  if (!args.includes('--sync') && !args.includes('--backfill')) {
    throw new Error('pass --from-publish <file>, --sync or --backfill');
  }
  let token = null;
  try {
    token = await bearer();
  } catch (err) {
    if (!dryRun) throw err;
  }
  if (!dryRun && !token) throw new Error('no admin credentials for ' + PROJECT + ' (trigger sync-app-updates.yml or run firebase login on Elton\'s Mac)');

  const docs = await collectBackfill();
  const existing = token ? await existingIds(token, docs) : new Set();
  const missing = docs.filter((d) => !existing.has(d.groupId));
  if (dryRun) {
    for (const d of missing) console.log(d.createdAt, d.runtimeVersion.slice(0, 8), d.platforms.join(','), d.groupId, JSON.stringify(d.message));
    console.log(missing.length + ' missing update group(s) of ' + docs.length + ' listed (dry run)');
    return;
  }
  let recorded = 0;
  for (let i = 0; i < missing.length; i += 8) {
    const results = await Promise.allSettled(missing.slice(i, i + 8).map((d) => writeDoc(token, d, true)));
    recorded += results.filter((r) => r.status === 'fulfilled' && r.value).length;
    const failed = results.find((r) => r.status === 'rejected');
    if (failed) throw failed.reason;
  }
  console.log('update history: recorded ' + recorded + ' update group(s); ' + (docs.length - missing.length) + ' already present');
}

function isMain() {
  try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); }
  catch { return false; }
}

if (isMain()) {
  main().catch((err) => {
    console.error((soft ? 'warning' : 'error') + ': update history not recorded: ' + (err?.message || err));
    process.exit(soft ? 0 : 1);
  });
}
