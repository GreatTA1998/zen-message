#!/usr/bin/env node
/**
 * Mint throwaway A→B friends in the Firestore-direct collections (never Elton's subjects).
 * Writes a custom token into the booted iOS Simulator AsyncStorage harness so the app signs in.
 *
 * Requires FIREBASE_SERVICE_ACCOUNT in the environment (JSON). Never prints tokens or the SA.
 *
 * Usage (from expo/):
 *   node scripts/seed-sim-friends.mjs
 *   node scripts/seed-sim-friends.mjs --cleanup
 */
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { adminAuth, adminDb } from '../../src/lib/admin.js';
import {
  PROFILE, USER, edgePath, profileDoc, settingsDoc, edgeDoc, normalizeId,
} from '../src/data/schema.js';

const PICKED_KEY = 'zen-message.picked-contact';
const HARNESS_KEY = 'zen-message.harness';
const ROOT = dirname(fileURLToPath(import.meta.url));
const STATE_FILE = join(ROOT, '.sim-friends.json');
const BUNDLE = 'com.greatta1998.zenmessage';

const sh = (cmd, args) => {
  const r = spawnSync(cmd, args, { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`${cmd} ${args.join(' ')} failed: ${r.stderr || r.stdout}`);
  return r.stdout.trim();
};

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

async function deleteUserTree(db, auth, uid) {
  const id = normalizeId(uid);
  const batch = db.batch();
  const contacts = await db.collection(USER).doc(id).collection('contacts').get();
  for (const doc of contacts.docs) batch.delete(doc.ref);
  batch.delete(db.doc(`${USER}/${id}`));
  batch.delete(db.doc(`${PROFILE}/${id}`));
  await batch.commit();
  try { await auth.deleteUser(id); } catch (error) {
    if (error?.code !== 'auth/user-not-found') throw error;
  }
}

async function cleanupPrior() {
  if (!existsSync(STATE_FILE)) return;
  const prior = JSON.parse(readFileSync(STATE_FILE, 'utf8'));
  const ids = [prior?.a?.userId, prior?.b?.userId].filter(Boolean);
  if (!ids.length) return;
  const auth = adminAuth();
  const db = adminDb();
  for (const id of ids) await deleteUserTree(db, auth, id);
  console.log('cleaned prior sim users', ids.join(','));
}

async function ensureUser(auth, db, uid, firstName) {
  const id = normalizeId(uid);
  try { await auth.getUser(id); }
  catch (error) {
    if (error?.code !== 'auth/user-not-found') throw error;
    await auth.createUser({ uid: id, displayName: firstName });
  }
  await db.doc(`${PROFILE}/${id}`).set(profileDoc({ firstName }), { merge: true });
  await db.doc(`${USER}/${id}`).set(settingsDoc({ mode: 'relaxed', onboarded: true, offsetMinutes: 0 }), { merge: true });
}

async function linkFriends(db, a, b) {
  const batch = db.batch();
  batch.set(db.doc(edgePath(a, b)), edgeDoc({ status: 'active', notifyAll: false, readAt: null }));
  batch.set(db.doc(edgePath(b, a)), edgeDoc({ status: 'active', notifyAll: false, readAt: null }));
  await batch.commit();
}

async function main() {
  const cleanupOnly = process.argv.includes('--cleanup');
  await cleanupPrior();
  if (cleanupOnly) {
    try { sh('rm', ['-f', STATE_FILE]); } catch { /* */ }
    return;
  }

  const stamp = Date.now().toString().slice(-5);
  const aId = normalizeId(`9${stamp}`);
  const bId = normalizeId(`8${stamp}`);
  const auth = adminAuth();
  const db = adminDb();

  await ensureUser(auth, db, aId, 'SimA');
  await ensureUser(auth, db, bId, 'SimB');
  await linkFriends(db, aId, bId);

  const customToken = await auth.createCustomToken(aId);
  // App must be installed once so the data container exists.
  writeAsyncStorage({
    [PICKED_KEY]: bId,
    [HARNESS_KEY]: JSON.stringify({
      id: aId,
      firstName: 'SimA',
      friendId: bId,
      friendName: 'SimB',
      customToken,
    }),
  });

  const state = {
    stamp,
    a: { userId: aId },
    b: { userId: bId },
    createdAt: new Date().toISOString(),
  };
  writeFileSync(STATE_FILE, JSON.stringify(state, null, 2));
  console.log(JSON.stringify({ ok: true, aUserId: aId, bUserId: bId, stamp }, null, 2));
}

main().catch((error) => {
  console.error(error?.code || error?.message || 'seed failed');
  process.exit(1);
});
