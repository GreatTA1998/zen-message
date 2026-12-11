#!/usr/bin/env node
/**
 * Remove redundant contact edges when the same display name appears twice for one user
 * (e.g. Apple letter+friendCode vs accidental Google numeric). Prefer keeping the
 * letter+friendCode peer; drop the numeric peer with no friendCode.
 *
 * Dry-run: `--live`. Apply: `--live --apply` + MIGRATE_ALLOW_PRODUCTION=1.
 * Optional: `--owner=PPX` to limit owners.
 */
import { PROFILE, USER, isLegacyId, isZenId, normalizeId } from '../expo/src/data/schema.js';

const apply = process.argv.includes('--apply');
const allowProd = process.env.MIGRATE_ALLOW_PRODUCTION === '1';
const emu = Boolean(process.env.FIRESTORE_EMULATOR_HOST);
const ownerFilter = (process.argv.find((a) => a.startsWith('--owner=')) || '').slice('--owner='.length);
if (!process.argv.includes('--live')) { console.error('usage: --live [--apply] [--owner=UID]'); process.exit(2); }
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

const fs = await db();
const profiles = {};
for (const d of (await fs.collection(PROFILE).get()).docs) profiles[d.id] = d.data() || {};

const owners = Object.keys(profiles).filter((id) => !ownerFilter || id === ownerFilter);
const deletes = [];
const skipped = [];

for (const owner of owners) {
  const edges = (await fs.collection(USER).doc(owner).collection('contacts').get()).docs
    .map((d) => ({ id: d.id, ...d.data() }));
  const byName = new Map();
  for (const e of edges) {
    const name = String(profiles[e.id]?.firstName || '').trim().toLowerCase();
    if (!name || name === 'blocked') continue;
    if (e.status === 'blocked') continue;
    if (!byName.has(name)) byName.set(name, []);
    byName.get(name).push(e);
  }
  for (const [name, group] of byName) {
    if (group.length < 2) continue;
    const keepers = group.filter((e) => isLegacyId(e.id) && isZenId(profiles[e.id]?.friendCode));
    const drops = group.filter((e) => isZenId(e.id) && !profiles[e.id]?.friendCode);
    if (!keepers.length || !drops.length) {
      skipped.push({ owner, name, peers: group.map((e) => e.id), reason: 'no_letter_vs_orphan_numeric' });
      continue;
    }
    for (const drop of drops) {
      deletes.push({
        owner,
        peer: drop.id,
        keep: keepers.map((k) => k.id),
        name,
        paths: [`${USER}/${owner}/contacts/${drop.id}`, `${USER}/${drop.id}/contacts/${owner}`],
      });
    }
  }
}

const out = {
  dryRun: !apply,
  ownerFilter: ownerFilter || null,
  deleteCount: deletes.length,
  deletes,
  skipped,
};
console.log(JSON.stringify(out, null, 2));

if (!apply) { console.error('\ndry run only — nothing written'); process.exit(0); }

for (const row of deletes) {
  const batch = fs.batch();
  for (const path of row.paths) batch.delete(fs.doc(path));
  await batch.commit();
}
console.error(JSON.stringify({ applied: true, deleted: deletes.length }));
