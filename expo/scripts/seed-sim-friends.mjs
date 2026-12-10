#!/usr/bin/env node
/**
 * Mint throwaway A→B friends on production cloudApi (`zenExpoState/live`), never Elton's subjects.
 * Writes A's session token into the booted iOS Simulator AsyncStorage so the real app boots signed-in.
 *
 * Usage (from expo/):
 *   node scripts/seed-sim-friends.mjs
 *   node scripts/seed-sim-friends.mjs --cleanup   # delete subjects from a prior run's .sim-friends.json
 */
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createCloudApi, createFirestoreStorage } from '../src/cloudApi.js';

const DOC = 'live';
const STORE = 'zen-message.device';
const SESSION_KEY = 'zen-message.session';
const PICKED_KEY = 'zen-message.picked-contact';
const ROOT = dirname(fileURLToPath(import.meta.url));
const STATE_FILE = join(ROOT, '.sim-friends.json');
const BUNDLE = 'com.greatta1998.zenmessage';

const sh = (cmd, args) => {
  const r = spawnSync(cmd, args, { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`${cmd} ${args.join(' ')} failed: ${r.stderr || r.stdout}`);
  return r.stdout.trim();
};

async function removeSubjects(subjects) {
  const storage = createFirestoreStorage(DOC);
  await storage.transact(async (store) => {
    const raw = await store.getItem(STORE);
    const state = raw ? JSON.parse(raw) : { users: {}, sessions: {} };
    const drop = new Set(
      Object.entries(state.users)
        .filter(([, user]) => subjects.has(`${user.provider}:${user.subject}`))
        .map(([id]) => id),
    );
    if (!drop.size) return;
    for (const id of drop) delete state.users[id];
    for (const [token, id] of Object.entries(state.sessions || {})) if (drop.has(id)) delete state.sessions[token];
    for (const user of Object.values(state.users)) {
      user.contacts = (user.contacts || []).filter((item) => !drop.has(item.id));
      user.messages = (user.messages || []).filter((item) => !drop.has(item.contactId));
      if (drop.has(user.contactId)) user.contactId = user.contacts[0]?.id ?? null;
    }
    await store.setItem(STORE, JSON.stringify(state));
  });
}

function asyncStorageDir() {
  const data = sh('xcrun', ['simctl', 'get_app_container', 'booted', BUNDLE, 'data']);
  return join(data, 'Library/Application Support', BUNDLE, 'RCTAsyncLocalStorage_V1');
}

function writeAsyncStorage(entries) {
  const dir = asyncStorageDir();
  sh('mkdir', ['-p', dir]);
  let manifest = {};
  const manifestPath = join(dir, 'manifest.json');
  if (existsSync(manifestPath)) {
    try { manifest = JSON.parse(readFileSync(manifestPath, 'utf8')); } catch { manifest = {}; }
  }
  for (const [key, value] of Object.entries(entries)) {
    const str = value == null ? null : String(value);
    if (str == null) {
      delete manifest[key];
      const file = join(dir, createHash('md5').update(key).digest('hex'));
      try { sh('rm', ['-f', file]); } catch { /* missing */ }
      continue;
    }
    if (str.length < 1024) {
      manifest[key] = str;
    } else {
      const file = createHash('md5').update(key).digest('hex');
      writeFileSync(join(dir, file), str);
      manifest[key] = null;
    }
  }
  writeFileSync(manifestPath, JSON.stringify(manifest));
  return { dir, keys: Object.keys(entries) };
}

async function cleanupPrior() {
  if (!existsSync(STATE_FILE)) return;
  const prior = JSON.parse(readFileSync(STATE_FILE, 'utf8'));
  if (prior?.subjects?.length) {
    await removeSubjects(new Set(prior.subjects));
    console.log('cleaned prior subjects', prior.subjects);
  }
}

async function main() {
  const cleanupOnly = process.argv.includes('--cleanup');
  await cleanupPrior();
  if (cleanupOnly) {
    try { sh('rm', ['-f', STATE_FILE]); } catch { /* */ }
    return;
  }

  const stamp = `sim-send-${Date.now()}`;
  const aSubject = `${stamp}-a`;
  const bSubject = `${stamp}-b`;
  const subjects = [`apple:${aSubject}`, `apple:${bSubject}`];
  const api = createCloudApi(DOC);

  const a = await api('/v1/session', { method: 'POST', body: { provider: 'apple', subject: aSubject, firstName: 'SimA' } });
  const b = await api('/v1/session', { method: 'POST', body: { provider: 'apple', subject: bSubject, firstName: 'SimB' } });
  await api('/v1/profile', { token: a.token, method: 'POST', body: { nickname: 'SimA' } });
  await api('/v1/profile', { token: b.token, method: 'POST', body: { nickname: 'SimB' } });
  await api('/v1/contacts', { token: a.token, method: 'POST', body: { code: b.user.id } });
  await api('/v1/friend-request/accept', { token: b.token, method: 'POST', body: { contactId: a.user.id } });

  const inbox = await api('/v1/inbox?offset=0', { token: a.token });
  const friend = (inbox.contacts || []).find((c) => c.id === b.user.id);
  if (!friend || friend.status !== 'active') throw new Error('friendship not active');

  // App must be installed once so the data container exists.
  writeAsyncStorage({
    [SESSION_KEY]: a.token,
    [PICKED_KEY]: b.user.id,
    'zen-message.harness': JSON.stringify({
      id: a.user.id,
      firstName: 'SimA',
      friendId: b.user.id,
      friendName: 'SimB',
    }),
  });

  const state = {
    stamp,
    subjects,
    a: { token: a.token, userId: a.user.id, subject: aSubject },
    b: { token: b.token, userId: b.user.id, subject: bSubject },
    createdAt: new Date().toISOString(),
  };
  writeFileSync(STATE_FILE, JSON.stringify(state, null, 2));
  console.log(JSON.stringify({ ok: true, aUserId: a.user.id, bUserId: b.user.id, stamp }, null, 2));
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
