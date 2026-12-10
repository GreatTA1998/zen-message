#!/usr/bin/env node
/**
 * Backup zenExpoState/<doc> JSON to .migration-backups/ (gitignored).
 * Usage: node scripts/backup-zen-live.mjs [--doc live]
 * Never writes to Firestore.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createFirestoreStorage } from '../src/cloudApi.js';
import { planSplitBackfill } from '../src/splitState.js';

const arg = (name, fallback) => {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : fallback;
};
const docId = arg('--doc', 'live');
const KEY = 'zen-message.device';
const backupDir = join(dirname(fileURLToPath(import.meta.url)), '../../.migration-backups');
mkdirSync(backupDir, { recursive: true });

const state = createFirestoreStorage(docId);
const raw = await state.transact(async (store) => store.getItem(KEY));
if (!raw) {
  console.log(JSON.stringify({ ok: false, error: 'no state doc', docId }));
  process.exit(1);
}

const parsed = JSON.parse(raw);
const plan = planSplitBackfill(parsed);
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const path = join(backupDir, `zenExpoState-${docId}-${stamp}.json`);
writeFileSync(path, raw);
const metaPath = join(backupDir, `zenExpoState-${docId}-${stamp}.meta.json`);
writeFileSync(metaPath, JSON.stringify({
  docId,
  bytes: raw.length,
  backedUpAt: new Date().toISOString(),
  plan: { users: plan.users, contacts: plan.contacts, messages: plan.messages, sessions: plan.sessions, reports: plan.reports },
}, null, 2));

console.log(JSON.stringify({
  ok: true,
  path,
  metaPath,
  bytes: raw.length,
  users: plan.users,
  contacts: plan.contacts,
  messages: plan.messages,
  sessions: plan.sessions,
  reports: plan.reports,
}, null, 2));
