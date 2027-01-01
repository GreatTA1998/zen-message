#!/usr/bin/env node
/**
 * Record published EAS updates in Firestore appUpdates/{groupId}, the source for
 * "Update history" in the profile menu.
 *
 *   node scripts/record-app-update.mjs --from-publish <eas-update --json output file>
 *   node scripts/record-app-update.mjs --backfill [--days 14] [--branch production] [--dry-run]
 *
 * One doc per update group:
 *   { groupId, message, runtimeVersion, branch, platforms: ['ios'|'android'],
 *     updateIds: { ios?, android? }, gitCommit, createdAt, rollBackToEmbedded, recordedAt }
 *
 * Credentials (admin only; clients can never write appUpdates):
 *   GOOGLE_APPLICATION_CREDENTIALS / FIREBASE_SERVICE_ACCOUNT for project-z-e00fd, else
 *   FIREBASE_TOKEN or the local firebase-tools login (Elton's Mac).
 * With --soft (used by eas-update.sh) any failure only prints a warning and exits 0.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const PROJECT = 'project-z-e00fd';
const COLLECTION = 'appUpdates';
const args = process.argv.slice(2);
const opt = (name, fallback) => { const i = args.indexOf(name); return i >= 0 && args[i + 1] ? args[i + 1] : fallback; };
const soft = args.includes('--soft');
const dryRun = args.includes('--dry-run');

const eas = (argv) => JSON.parse(execFileSync('npx', ['-y', 'eas-cli@latest', ...argv, '--json'], {
  cwd: new URL('../', import.meta.url).pathname, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64e6,
}));

function titleFromManifest(fragment) {
  try { return JSON.parse(fragment)?.extra?.expoClient?.extra?.updateTitle || null; } catch { return null; }
}

/** Platform updates of one group (from `eas update --json` or `eas update:view`) -> one history doc. */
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

async function accessToken() {
  if (process.env.GOOGLE_OAUTH_ACCESS_TOKEN) return process.env.GOOGLE_OAUTH_ACCESS_TOKEN;
  const roots = [join(homedir(), '.config/configstore/firebase-tools.json')];
  try { roots.push(join(execFileSync('npm', ['root', '-g'], { encoding: 'utf8' }).trim(), 'firebase-tools/lib/auth.js')); } catch { /* no global */ }
  for (const p of roots) {
    try {
      let auth = null;
      if (p.endsWith('.json')) {
        if (!existsSync(p)) continue;
        const root = execFileSync('npm', ['root', '-g'], { encoding: 'utf8' }).trim();
        auth = require(join(root, 'firebase-tools/lib/auth.js'));
      } else if (existsSync(p)) auth = require(p);
      const refresh = process.env.FIREBASE_TOKEN || auth?.getGlobalDefaultAccount?.()?.tokens?.refresh_token;
      if (!refresh || !auth?.getAccessToken) continue;
      const tok = await auth.getAccessToken(refresh, []);
      if (tok?.access_token) return tok.access_token;
    } catch { /* next */ }
  }
  return null;
}

function serviceAccount() {
  for (const raw of [process.env.GOOGLE_APPLICATION_CREDENTIALS && existsSync(process.env.GOOGLE_APPLICATION_CREDENTIALS) ? readFileSync(process.env.GOOGLE_APPLICATION_CREDENTIALS, 'utf8') : null, process.env.FIREBASE_SERVICE_ACCOUNT]) {
    try {
      const cred = raw && JSON.parse(raw);
      // The box's FIREBASE_SERVICE_ACCOUNT belongs to another project; ignore it rather than fail.
      if (cred?.project_id === PROJECT && cred.private_key) return cred;
    } catch { /* ignore */ }
  }
  return null;
}

async function bearer() {
  const cred = serviceAccount();
  if (cred) {
    try {
      const admin = require('firebase-admin');
      const app = admin.initializeApp({ credential: admin.credential.cert(cred), projectId: PROJECT }, 'history');
      return (await app.options.credential.getAccessToken()).access_token;
    } catch { /* fall back to login */ }
  }
  return accessToken();
}

const enc = (v) => {
  if (v == null) return { nullValue: null };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(enc) } };
  if (typeof v === 'object') return { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, enc(x)])) } };
  return { stringValue: String(v) };
};

async function writeDoc(token, d) {
  const url = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents/${COLLECTION}/${encodeURIComponent(d.groupId)}`;
  const fields = {
    groupId: enc(d.groupId), message: enc(d.message), runtimeVersion: enc(d.runtimeVersion), branch: enc(d.branch),
    platforms: enc(d.platforms), updateIds: enc(d.updateIds), gitCommit: enc(d.gitCommit),
    createdAt: { timestampValue: d.createdAt }, rollBackToEmbedded: enc(d.rollBackToEmbedded),
    recordedAt: { timestampValue: new Date().toISOString() },
  };
  const res = await fetch(url, { method: 'PATCH', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ fields }) });
  if (!res.ok) throw new Error(`Firestore write ${d.groupId}: HTTP ${res.status} ${(await res.text()).slice(0, 200)}`);
}

async function collectBackfill() {
  const days = Number(opt('--days', '14'));
  const since = Date.now() - days * 86400e3;
  const branch = opt('--branch', 'production');
  const docs = [];
  for (let offset = 0; offset < 1000; offset += 50) {
    const page = eas(['update:list', '--branch', branch, '--limit', '50', '--offset', String(offset)]).currentPage || [];
    let older = 0;
    for (const g of page) {
      const doc = historyDoc(eas(['update:view', g.group]));
      if (!doc) continue;
      if (+new Date(doc.createdAt) < since) { older++; continue; }
      docs.push(doc);
    }
    // Pages are newest first; stop once a whole page is older than the window.
    if (page.length < 50 || (page.length && older === page.length)) break;
  }
  return docs;
}

async function main() {
  let docs = [];
  const publishFile = opt('--from-publish', null);
  if (publishFile) {
    const doc = historyDoc(JSON.parse(readFileSync(publishFile, 'utf8')));
    if (doc) docs = [doc];
  } else if (args.includes('--backfill')) {
    docs = await collectBackfill();
  } else {
    throw new Error('pass --from-publish <file> or --backfill');
  }
  if (dryRun) {
    for (const d of docs) console.log(d.createdAt, d.runtimeVersion.slice(0, 8), d.platforms.join(','), d.groupId, JSON.stringify(d.message));
    console.log(`${docs.length} update group(s) (dry run)`);
    return;
  }
  const token = await bearer();
  if (!token) throw new Error('no admin credentials for ' + PROJECT + ' (run on Elton\'s Mac, which has firebase login)');
  for (const d of docs) await writeDoc(token, d);
  console.log(`update history: recorded ${docs.length} update group(s)`);
}

main().catch((err) => {
  console.error(`${soft ? 'warning' : 'error'}: update history not recorded: ${err?.message || err}`);
  process.exit(soft ? 0 : 1);
});
