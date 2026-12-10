#!/usr/bin/env node
/**
 * Dry-run projection of zenExpoState/<doc> → zenUsers / zenSessions paths.
 * Default: read live (or --from <backup.json>), print counts. Never writes Firestore.
 * Optional: --write-report <path> saves path list for review.
 *
 * Apply / dual-write is Stage 2+ (flags off in splitState.SPLIT_FLAGS).
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { createFirestoreStorage } from '../src/cloudApi.js';
import { SPLIT_FLAGS, planSplitBackfill } from '../src/splitState.js';

const arg = (name, fallback) => {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : fallback;
};
const fromBackup = arg('--from');
const reportPath = arg('--write-report');
const docId = arg('--doc', 'live');
const KEY = 'zen-message.device';

if (SPLIT_FLAGS.writeGranular || SPLIT_FLAGS.dualWrite || SPLIT_FLAGS.cutover) {
  console.error('Refusing dry-run: a split flag is unexpectedly on. Fix SPLIT_FLAGS.');
  process.exit(2);
}

let raw;
if (fromBackup) {
  raw = readFileSync(fromBackup, 'utf8');
} else {
  const state = createFirestoreStorage(docId);
  raw = await state.transact(async (store) => store.getItem(KEY));
}
if (!raw) {
  console.log(JSON.stringify({ ok: false, error: 'no state', docId, fromBackup: fromBackup || null }));
  process.exit(1);
}

const parsed = JSON.parse(raw);
const plan = planSplitBackfill(parsed);
const summary = {
  ok: true,
  dryRun: true,
  wouldWriteFirestore: false,
  source: fromBackup || `zenExpoState/${docId}`,
  bytes: raw.length,
  users: plan.users,
  contacts: plan.contacts,
  messages: plan.messages,
  sessions: plan.sessions,
  reports: plan.reports,
  pathCount: plan.paths.length,
  flags: { ...SPLIT_FLAGS },
  samplePaths: plan.paths.slice(0, 12),
};

if (reportPath) {
  writeFileSync(reportPath, JSON.stringify({ ...summary, paths: plan.paths }, null, 2));
  summary.reportPath = reportPath;
}

console.log(JSON.stringify(summary, null, 2));
