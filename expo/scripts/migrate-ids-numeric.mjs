#!/usr/bin/env node
/**
 * Letter-ID → two-digit numeric migration for zenExpoState/<doc>.
 * Dry run (default): node scripts/migrate-ids-numeric.mjs
 * Verify restore:     node scripts/migrate-ids-numeric.mjs --verify-restore
 * Apply (Elton only): node scripts/migrate-ids-numeric.mjs --apply
 * Restore backup:     node scripts/migrate-ids-numeric.mjs --restore <backupPath>
 */
import { writeFileSync, readFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createFirestoreStorage } from '../src/cloudApi.js';
import { invertMapping, listRewrites, planIdMigration, rewriteStateIds } from '../src/migrateIds.js';

const arg = (name, fallback) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : fallback; };
const apply = process.argv.includes('--apply'), verify = process.argv.includes('--verify-restore');
const restorePath = arg('--restore'), docId = arg('--doc', 'live'), KEY = 'zen-message.device';
const backupDir = join(dirname(fileURLToPath(import.meta.url)), '../../.migration-backups');
const state = createFirestoreStorage(docId);
const raw = await state.transact(async (store) => store.getItem(KEY));
if (!raw) { console.log('no state doc'); process.exit(0); }

if (restorePath) {
  const backup = readFileSync(restorePath, 'utf8'); JSON.parse(backup);
  await state.transact(async (store) => { await store.setItem(KEY, backup); });
  console.log(JSON.stringify({ ok: true, restoredFrom: restorePath, docId }, null, 2));
  process.exit(0);
}

const parsed = JSON.parse(raw), mapping = planIdMigration(parsed), rewrites = listRewrites(parsed, mapping);
const next = rewriteStateIds(parsed, mapping), restored = rewriteStateIds(next, invertMapping(mapping));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const restoreOk = Object.keys(parsed.users || {}).every((id) => same(restored.users[id], parsed.users[id]))
  && same(Object.entries(parsed.sessions || {}).sort(), Object.entries(restored.sessions || {}).sort())
  && same(parsed.reports || null, restored.reports || null);

console.log(JSON.stringify({
  docId, dryRun: !apply, userCount: Object.keys(parsed.users || {}).length, mapping, rewriteCount: rewrites.length, rewrites,
  restoreVerifiedInMemory: restoreOk,
  restorePath: 'Before --apply this script writes a full-doc backup; restore with --restore <backupPath>. Inverse mapping also restores in memory.',
}, null, 2));

if (verify && !restoreOk) { console.error('restore verification failed'); process.exit(1); }
if (!apply) { console.error('\ndry run only — nothing written'); process.exit(0); }

mkdirSync(backupDir, { recursive: true });
const backupPath = join(backupDir, `${docId}-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
writeFileSync(backupPath, raw);
await state.transact(async (store) => {
  const live = JSON.parse(await store.getItem(KEY)), planned = planIdMigration(live);
  const rewritten = rewriteStateIds(live, planned);
  await store.setItem(KEY, JSON.stringify(rewritten), rewritten);
});
console.error(JSON.stringify({ applied: true, backupPath, docId }, null, 2));
