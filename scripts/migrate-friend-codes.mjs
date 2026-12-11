#!/usr/bin/env node
/** Letter Auth UIDs → zenCodes aliases. Dry-run: `--live`. Apply: `--live --apply` + MIGRATE_ALLOW_PRODUCTION=1. */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { friendCodePlanOk, planFriendCodes } from '../src/lib/accountCodes.js';
import { CODES, MESSAGE, PROFILE, USER, isLegacyId, normalizeId } from '../expo/src/data/schema.js';

const apply = process.argv.includes('--apply'), allowProd = process.env.MIGRATE_ALLOW_PRODUCTION === '1';
const emu = Boolean(process.env.FIRESTORE_EMULATOR_HOST);
const backupDir = join(dirname(fileURLToPath(import.meta.url)), '../.migration-backups');
if (!process.argv.includes('--live')) { console.error('usage: --live [--apply]'); process.exit(2); }
if (!emu && !process.env.FIREBASE_SERVICE_ACCOUNT) { console.error('FIREBASE_SERVICE_ACCOUNT missing'); process.exit(2); }
if (!emu && apply && !allowProd) { console.error('refusing --apply: set MIGRATE_ALLOW_PRODUCTION=1'); process.exit(2); }

async function db() {
  if (emu) {
    const { getApps, initializeApp } = await import('firebase-admin/app');
    const { getFirestore } = await import('firebase-admin/firestore');
    if (!getApps().length) initializeApp({ projectId: process.env.GCLOUD_PROJECT || 'demo-zen' });
    return getFirestore();
  }
  return (await import('../src/lib/admin.js')).adminDb();
}

const fs = await db(), profiles = {}, existingCodes = {}, edges = [], messages = [], seen = new Set();
for (const d of (await fs.collection(PROFILE).get()).docs) profiles[d.id] = d.data() || {};
for (const d of (await fs.collection(CODES).get()).docs) existingCodes[d.id] = d.data() || {};
const letter = Object.keys(profiles).filter(isLegacyId);
for (const uid of letter) {
  for (const c of (await fs.collection(USER).doc(uid).collection('contacts').get()).docs) edges.push({ owner: uid, peer: c.id });
  for (const d of (await fs.collection(MESSAGE).where('members', 'array-contains', uid).get()).docs) {
    if (seen.has(d.id)) continue;
    seen.add(d.id);
    messages.push({ id: d.id, members: (d.data()?.members || []).map(normalizeId) });
  }
}
const plan = planFriendCodes(profiles, existingCodes);
const ok = friendCodePlanOk(plan);
const out = {
  dryRun: !apply, mapping: plan.mapping, writeCount: plan.writes.length,
  counts: { profiles: Object.keys(profiles).length, letterUsers: letter.length, codes: Object.keys(existingCodes).length, edges: edges.length, messages: messages.length },
  verify: { ok, letterUsers: letter.length, edgeCount: edges.length, messageCount: messages.length, forbiddenWrites: ok ? 0 : plan.writes.length },
};
console.log(JSON.stringify(out, null, 2));
if (!ok) process.exit(1);
if (!apply) { console.error('\ndry run only — nothing written'); process.exit(0); }
mkdirSync(backupDir, { recursive: true });
const backupPath = join(backupDir, `friend-codes-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
writeFileSync(backupPath, JSON.stringify({ profiles, existingCodes, edges, messages, counts: out.counts }));
for (let i = 0; i < plan.writes.length; i += 400) {
  const batch = fs.batch();
  for (const w of plan.writes.slice(i, i + 400)) {
    if (w.kind === 'zenCodes') batch.set(fs.doc(w.path), { uid: w.uid });
    else batch.set(fs.doc(w.path), { friendCode: w.code }, { merge: true });
  }
  await batch.commit();
}
console.error(JSON.stringify({ applied: true, backupPath, opCount: plan.writes.length }));
