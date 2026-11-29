#!/usr/bin/env node
// One-time cleanup: move drawings/photos that are still stored inline in the shared state doc into their own
// media docs (same as new sends do), replacing each with a `zen-media:` ref. Frees most of the 1 MiB state doc.
//
// Dry run (default, read-only):   node scripts/offload-inline-media.mjs
// Apply to production:            node scripts/offload-inline-media.mjs --apply
// Against the emulator:           node scripts/offload-inline-media.mjs --emulator 127.0.0.1:8080 --project demo-zen [--doc live] [--apply]
// Run --apply only after every client (iOS OTA + web) runs a build that renders `zen-media:` refs.
import { createFirestoreStorage } from '../src/cloudApi.js';
import { messagePhoto } from '../src/delivery.js';
import { isMediaRef, mediaIdFor, mediaRef } from '../src/mediaRef.js';

const arg = (name, fallback) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : fallback; };
const apply = process.argv.includes('--apply'), emu = arg('--emulator'), docId = arg('--doc', 'live');
const storage = createFirestoreStorage(docId, emu ? { host: `http://${emu}`, project: arg('--project', 'demo-zen') } : {});
const KEY = 'zen-message.device';

const raw = await storage.transact(async (store) => store.getItem(KEY));
if (!raw) { console.log('no state doc'); process.exit(0); }
const plan = new Map(); // mediaId -> data URI
const scan = (state, uploaded = null) => {
  let refs = 0;
  for (const user of Object.values(state.users || {})) for (const m of user.messages || []) for (const kind of ['sticker', 'photo']) {
    const v = m[kind]; if (typeof v !== 'string' || isMediaRef(v) || !messagePhoto(v)) continue;
    const id = mediaIdFor(m.id, kind); if (!id || (uploaded && !uploaded.has(id))) continue;
    if (!uploaded) plan.set(id, messagePhoto(v));
    m[kind] = mediaRef(id); refs += 1;
  }
  return refs;
};
const preview = JSON.parse(raw), refs = scan(preview), after = JSON.stringify(preview);
console.log(`${docId}: ${Buffer.byteLength(raw)} bytes now; ${refs} inline media fields in ${plan.size} media docs; ${Buffer.byteLength(after)} bytes after`);
if (!apply) { console.log('dry run, nothing written (pass --apply to write)'); process.exit(0); }
for (const [id, data] of plan) await storage.putMedia(id, data); // idempotent; written before any ref points at it
for (const [id, data] of plan) if ((await storage.getMedia(id)) !== data) throw new Error(`media ${id} did not read back`);
// Re-scan inside the transaction so concurrent writes are never lost (optimistic, retried on conflict);
// only media uploaded above is swapped for a ref. Anything newer stays inline until the next run.
const uploaded = new Set(plan.keys());
await storage.transact(async (store) => { const state = JSON.parse(await store.getItem(KEY)); scan(state, uploaded); await store.setItem(KEY, JSON.stringify(state)); });
console.log('applied');
