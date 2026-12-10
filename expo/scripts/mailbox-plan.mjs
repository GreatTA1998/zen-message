#!/usr/bin/env node
/**
 * Read-only plan for the per-user mailbox layout (docs/zen-message-data-split.md). Never writes Firestore.
 *   node scripts/mailbox-plan.mjs [--doc live]          backs up zenExpoState/<doc> to .migration-backups/, then plans
 *   node scripts/mailbox-plan.mjs --from <backup.json>  plans from a backup
 * Prints doc counts, largest docs, id problems, and whether the projection assembles back to the same users.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { createFirestoreStorage } from '../src/cloudApi.js';
import { assembleBlob, projectBlob } from '../src/mailbox.js';

const arg = (name) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : undefined; };
const from = arg('--from'), docId = arg('--doc') || 'live';
let raw = from ? readFileSync(from, 'utf8') : await createFirestoreStorage(docId).transact((store) => store.getItem('zen-message.device'));
if (!raw) { console.error(`no state in ${from || `zenExpoState/${docId}`}`); process.exit(1); }
let backup = from || null;
if (!from) {
  const dir = join(dirname(fileURLToPath(import.meta.url)), '../../.migration-backups');
  mkdirSync(dir, { recursive: true });
  backup = join(dir, `zenExpoState-${docId}-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
  writeFileSync(backup, raw);
}

const state = JSON.parse(raw), now = Date.now();
const plan = projectBlob(state, { hashToken: (t) => createHash('sha256').update(t).digest('hex'), now });
const bytes = (fields) => Buffer.byteLength(JSON.stringify(fields));
const largest = (rows) => rows.sort((a, b) => b.bytes - a.bytes).slice(0, 3);
const messages = plan.users.flatMap((u) => u.messages.map((m) => ({ path: `zenUsers/${u.id}/messages/${m.id}`, bytes: bytes(m.fields) })));
const same = isDeepStrictEqual(assembleBlob(plan).users, state.users);
console.log(JSON.stringify({
  source: from || `zenExpoState/${docId}`, backup, blobBytes: Buffer.byteLength(raw),
  docs: { users: plan.users.length, messages: messages.length, reports: plan.reports.length },
  dueNow: plan.users.filter((u) => u.fields.dueAt !== null && u.fields.dueAt <= now).length,
  largestUserDocs: largest(plan.users.map((u) => ({ path: `zenUsers/${u.id}`, bytes: bytes(u.fields) }))),
  largestMessageDocs: largest(messages),
  issues: plan.issues, roundTrip: same,
}, null, 2));
if (!same || plan.issues.invalidIds.length || plan.issues.duplicateMessageIds.length) process.exit(2);
