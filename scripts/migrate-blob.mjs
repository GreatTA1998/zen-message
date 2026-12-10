#!/usr/bin/env node
/**
 * Blob → Firestore-direct cutover helper (architecture §7).
 *
 *   node scripts/migrate-blob.mjs --from <backup.json>   dry-run plan (default)
 *   node scripts/migrate-blob.mjs --backup               local JSON backup (emulator, or allow-prod)
 *   node scripts/migrate-blob.mjs --write                cutover → wait → read blob → apply (emulator)
 *   node scripts/migrate-blob.mjs --notify               push cutover notice (emulator, or allow-prod)
 *
 * Dry-run reads only a local backup (`--from` or `MIGRATE_BLOB_BACKUP`).
 * Never targets production unless `MIGRATE_ALLOW_PRODUCTION=1` (Elton cutover only).
 * Secrets stay in env (`FIREBASE_SERVICE_ACCOUNT`); never argv or logs.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { applyPlan, notifyCutover, planBlob, writeCutover } from '../src/lib/migrateBlob.js';

const argv = process.argv.slice(2);
const has = (f) => argv.includes(f);
const arg = (name) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : undefined; };
const mode = has('--write') ? 'write' : has('--notify') ? 'notify' : has('--backup') ? 'backup' : 'dry';
const from = arg('--from') || process.env.MIGRATE_BLOB_BACKUP || '';
const docId = arg('--doc') || 'live';
const waitMs = has('--no-wait') ? 0 : Number(arg('--wait-ms') ?? (process.env.FIRESTORE_EMULATOR_HOST ? 0 : 60_000));
const allowProd = process.env.MIGRATE_ALLOW_PRODUCTION === '1';
const emu = Boolean(process.env.FIRESTORE_EMULATOR_HOST);
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const backupDir = join(root, '.migration-backups');

function refuseProd(action) {
  if (emu || allowProd) return;
  console.error(`refusing ${action}: set FIRESTORE_EMULATOR_HOST or MIGRATE_ALLOW_PRODUCTION=1`);
  process.exit(2);
}

function parseState(raw) {
  let v = JSON.parse(raw);
  if (v && typeof v.json === 'string') v = JSON.parse(v.json);
  if (!v?.users || typeof v.users !== 'object') throw new Error('invalid_blob');
  return v;
}

async function db() {
  if (emu) {
    const { getApps, initializeApp } = await import('firebase-admin/app');
    const { getFirestore } = await import('firebase-admin/firestore');
    if (!getApps().length) initializeApp({ projectId: process.env.GCLOUD_PROJECT || process.env.ZEN_EMULATOR_PROJECT || 'demo-zen' });
    return getFirestore();
  }
  const { adminDb } = await import('../src/lib/admin.js');
  return adminDb();
}

async function readFirestoreBlob() {
  refuseProd('firestore read');
  const snap = await (await db()).doc(`zenExpoState/${docId}`).get();
  if (!snap.exists) throw new Error(`missing zenExpoState/${docId}`);
  const data = snap.data();
  const raw = typeof data?.json === 'string' ? data.json : JSON.stringify(data);
  return { state: parseState(raw), source: `zenExpoState/${docId}`, raw };
}

function readFileBlob(path) {
  const raw = readFileSync(path, 'utf8');
  return { state: parseState(raw), source: path, raw };
}

function summary(plan, extra = {}) {
  return { ...plan.summary, ...extra }; // counts only — never tokens/subjects/bodies
}

try {
  if (mode === 'dry') {
    if (!from) {
      console.error('dry-run needs --from or MIGRATE_BLOB_BACKUP');
      process.exit(2);
    }
    const { state, source } = readFileBlob(from);
    console.log(JSON.stringify(summary(planBlob(state), { mode, source, dryRun: true }), null, 2));
    process.exit(0);
  }

  if (mode === 'backup') {
    const { state, source, raw } = from ? readFileBlob(from) : await readFirestoreBlob();
    mkdirSync(backupDir, { recursive: true });
    const path = join(backupDir, `zenExpoState-${docId}-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
    writeFileSync(path, raw);
    console.log(JSON.stringify(summary(planBlob(state), { mode, source, backup: path }), null, 2));
    process.exit(0);
  }

  if (mode === 'write') {
    refuseProd('write');
    const firestore = await db();
    await writeCutover(firestore);
    if (waitMs > 0) await new Promise((r) => setTimeout(r, waitMs));
    // Prefer a just-read Firestore blob after cutover; --from is for emulator fixtures only.
    const { state, source } = from && emu ? readFileBlob(from) : await readFirestoreBlob();
    const plan = planBlob(state);
    const result = await applyPlan(firestore, plan, { dryRun: false });
    console.log(JSON.stringify(summary(plan, { mode, source, cutover: true, waitMs, ...result }), null, 2));
    process.exit(0);
  }

  if (mode === 'notify') {
    refuseProd('notify');
    const { state, source } = from ? readFileBlob(from) : await readFirestoreBlob();
    const tokens = Object.values(state.users || {}).map((u) => u.pushToken).filter(Boolean);
    const result = await notifyCutover(tokens, { dryRun: false });
    console.log(JSON.stringify({ mode, source, tokens: result.tokens, sent: result.sent, ok: result.ok }, null, 2));
    process.exit(0);
  }
} catch (e) {
  const out = { error: e.code || e.message };
  if (e.mismatches) out.mismatches = e.mismatches.map((m) => ({ uid: m.uid, expected: m.expected, actual: m.actual }));
  if (e.drops) out.drops = e.drops; // { id, reason } — never silent
  console.error(JSON.stringify(out));
  process.exit(1);
}
