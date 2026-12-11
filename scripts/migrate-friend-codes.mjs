#!/usr/bin/env node
/**
 * Legacy letter Auth UIDs → numeric friend-code aliases (zenCodes + profile.friendCode).
 * Does NOT rewrite Auth UIDs, contacts, or messages.
 *
 *   node scripts/migrate-friend-codes.mjs --from <snapshot.json>   dry-run (default)
 *   node scripts/migrate-friend-codes.mjs --export <out.json>      live export (needs SA)
 *   node scripts/migrate-friend-codes.mjs --live                   live dry-run (needs SA)
 *   node scripts/migrate-friend-codes.mjs --live --apply           apply (needs SA + MIGRATE_ALLOW_PRODUCTION=1)
 *
 * Secrets: FIREBASE_SERVICE_ACCOUNT only. Never argv/logs.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { applyFriendCodes, planFriendCodes, verifyEdgesUntouched } from '../src/lib/migrateFriendCodes.js';
import { CODES, MESSAGE, PROFILE, USER, isLegacyId, normalizeId } from '../expo/src/data/schema.js';

const argv = process.argv.slice(2);
const has = (f) => argv.includes(f);
const arg = (name) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : undefined; };
const live = has('--live');
const apply = has('--apply');
const from = arg('--from');
const exportPath = arg('--export');
const allowProd = process.env.MIGRATE_ALLOW_PRODUCTION === '1';
const emu = Boolean(process.env.FIRESTORE_EMULATOR_HOST);
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const backupDir = join(root, '.migration-backups');

async function db() {
  if (emu) {
    const { getApps, initializeApp } = await import('firebase-admin/app');
    const { getFirestore } = await import('firebase-admin/firestore');
    if (!getApps().length) initializeApp({ projectId: process.env.GCLOUD_PROJECT || 'demo-zen' });
    return getFirestore();
  }
  // Lazy: only for --live/--export (needs firebase-admin + FIREBASE_SERVICE_ACCOUNT).
  const { adminDb } = await import('../src/lib/admin.js');
  return adminDb();
}

async function loadLiveSnapshot(firestore) {
  const profiles = {};
  const existingCodes = {};
  const edges = [];
  const messages = [];
  const profSnap = await firestore.collection(PROFILE).get();
  for (const d of profSnap.docs) profiles[d.id] = d.data() || {};
  const codeSnap = await firestore.collection(CODES).get();
  for (const d of codeSnap.docs) existingCodes[d.id] = d.data() || {};

  const letter = Object.keys(profiles).filter((id) => isLegacyId(id));
  for (const uid of letter) {
    const contacts = await firestore.collection(USER).doc(uid).collection('contacts').get();
    for (const c of contacts.docs) edges.push({ owner: uid, peer: c.id, status: c.data()?.status || null });
  }
  // Count messages that mention any letter uid (array-contains per uid).
  const seenMsg = new Set();
  for (const uid of letter) {
    const snap = await firestore.collection(MESSAGE).where('members', 'array-contains', uid).get();
    for (const d of snap.docs) {
      if (seenMsg.has(d.id)) continue;
      seenMsg.add(d.id);
      messages.push({ id: d.id, members: (d.data()?.members || []).map(normalizeId) });
    }
  }
  return {
    profiles,
    existingCodes,
    edges,
    messages,
    counts: {
      profiles: Object.keys(profiles).length,
      letterUsers: letter.length,
      numericUsers: Object.keys(profiles).filter((id) => !isLegacyId(id)).length,
      codes: Object.keys(existingCodes).length,
      edges: edges.length,
      messages: messages.length,
    },
  };
}

function loadFileSnapshot(path) {
  const raw = JSON.parse(readFileSync(path, 'utf8'));
  return {
    profiles: raw.profiles || {},
    existingCodes: raw.existingCodes || {},
    edges: raw.edges || [],
    messages: raw.messages || [],
    counts: raw.counts || null,
  };
}

function report(snapshot, plan, extra = {}) {
  const verify = verifyEdgesUntouched(snapshot, plan);
  return {
    dryRun: !apply,
    mapping: plan.mapping,
    writeCount: plan.writes.length,
    skipped: plan.skipped,
    counts: snapshot.counts || {
      profiles: Object.keys(snapshot.profiles).length,
      letterUsers: Object.keys(plan.mapping).length,
      codes: Object.keys(snapshot.existingCodes || {}).length,
      edges: (snapshot.edges || []).length,
      messages: (snapshot.messages || []).length,
    },
    verify,
    sample: Object.entries(plan.mapping).slice(0, 8).map(([uid, code]) => ({ uid, code, name: snapshot.profiles[uid]?.firstName || '' })),
    ...extra,
  };
}

try {
  if (exportPath || live) {
    if (!emu && !process.env.FIREBASE_SERVICE_ACCOUNT) {
      console.error('FIREBASE_SERVICE_ACCOUNT missing (live/export)');
      process.exit(2);
    }
    if (!emu && apply && !allowProd) {
      console.error('refusing --apply: set MIGRATE_ALLOW_PRODUCTION=1');
      process.exit(2);
    }
    const firestore = await db();
    const snapshot = await loadLiveSnapshot(firestore);
    if (exportPath) {
      mkdirSync(dirname(exportPath) === '.' ? backupDir : dirname(exportPath), { recursive: true });
      const out = exportPath.startsWith('/') ? exportPath : join(root, exportPath);
      writeFileSync(out, JSON.stringify({ ...snapshot, exportedAt: new Date().toISOString() }, null, 2));
      console.log(JSON.stringify({ ok: true, exportPath: out, counts: snapshot.counts }, null, 2));
      if (!live) process.exit(0);
    }
    const plan = planFriendCodes(snapshot.profiles, snapshot.existingCodes);
    const out = report(snapshot, plan, { source: 'live' });
    console.log(JSON.stringify(out, null, 2));
    if (!verifyEdgesUntouched(snapshot, plan).ok) process.exit(1);
    if (!apply) {
      console.error('\ndry run only — nothing written');
      process.exit(0);
    }
    mkdirSync(backupDir, { recursive: true });
    const backupPath = join(backupDir, `friend-codes-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
    writeFileSync(backupPath, JSON.stringify(snapshot, null, 2));
    const applied = applyFriendCodes(firestore, plan, { dryRun: false });
    await applied.commit();
    console.error(JSON.stringify({ applied: true, backupPath, opCount: applied.opCount }, null, 2));
    process.exit(0);
  }

  if (!from) {
    console.error('usage: --from <snapshot.json> | --live | --export <out.json>');
    process.exit(2);
  }
  const snapshot = loadFileSnapshot(from);
  const plan = planFriendCodes(snapshot.profiles, snapshot.existingCodes);
  const out = report(snapshot, plan, { source: from });
  console.log(JSON.stringify(out, null, 2));
  if (!out.verify.ok) process.exit(1);
  console.error('\ndry run only — nothing written');
} catch (err) {
  console.error(err?.stack || err);
  process.exit(1);
}
