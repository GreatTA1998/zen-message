#!/usr/bin/env node
// One-time cleanup: move drawings/photos still stored inline (base64) in the shared Firestore state doc into
// Firebase Storage (same layout as new sends: media/<uid>/<messageId>-s|p.<ext>), replacing each with a
// `zen-media:` ref. Frees most of the 1 MiB state doc.
//
// Dry run (default, read-only):  node scripts/offload-inline-media.mjs
// Apply to production:           node scripts/offload-inline-media.mjs --apply
//   (needs Storage set up, storage.rules deployed, and the Anonymous auth provider enabled; the script signs in
//    anonymously with the app's public API key and uploads as that uid)
// Against the emulators:         node scripts/offload-inline-media.mjs --emulators 127.0.0.1:8080,127.0.0.1:9199,127.0.0.1:9099 --project demo-zen [--doc live] [--apply]
// Run --apply only after every client (iOS OTA + web) runs a build that renders `zen-media:` refs.
import { createFirestoreStorage } from '../src/cloudApi.js';
import { messagePhoto } from '../src/delivery.js';
import { createStorageMedia, STORAGE_BUCKET } from '../src/mediaStorage.js';
import { isMediaRef, mediaIdFor } from '../src/mediaRef.js';

const API_KEY = 'AIzaSyCMj9SsNMKDI9EezOzg_jowsYUOfaCbivc';
const arg = (name, fallback) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : fallback; };
const apply = process.argv.includes('--apply'), docId = arg('--doc', 'live');
const emu = arg('--emulators')?.split(','), project = arg('--project', 'demo-zen');
const fsOpts = emu ? { host: `http://${emu[0]}`, project } : {};
const authBase = emu ? `http://${emu[2]}/identitytoolkit.googleapis.com` : 'https://identitytoolkit.googleapis.com';
const state = createFirestoreStorage(docId, fsOpts);
const KEY = 'zen-message.device';

const raw = await state.transact(async (store) => store.getItem(KEY));
if (!raw) { console.log('no state doc'); process.exit(0); }
const plan = new Map(); // mediaId -> data URI
const scan = (st, refs = null) => {
  let fields = 0;
  for (const user of Object.values(st.users || {})) for (const m of user.messages || []) for (const kind of ['sticker', 'photo']) {
    const v = m[kind]; if (typeof v !== 'string' || isMediaRef(v) || !messagePhoto(v)) continue;
    const id = mediaIdFor(m.id, kind); if (!id) continue;
    if (!refs) { plan.set(id, messagePhoto(v)); fields += 1; continue; }
    if (refs.has(id)) { m[kind] = refs.get(id); fields += 1; } // only media uploaded below is swapped
  }
  return fields;
};
const fields = scan(JSON.parse(raw)), inlineBytes = [...plan.values()].reduce((n, v) => n + v.length, 0);
console.log(`${docId}: ${Buffer.byteLength(raw)} bytes now; ${fields} inline media fields → ${plan.size} Storage objects (${inlineBytes} base64 chars)`);
if (!apply) { console.log('dry run, nothing written (pass --apply to write)'); process.exit(0); }

const signUp = await (await fetch(`${authBase}/v1/accounts:signUp?key=${API_KEY}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ returnSecureToken: true }) })).json();
if (!signUp.idToken) throw new Error(`anonymous sign-in failed: ${JSON.stringify(signUp.error || signUp)}`);
const who = { uid: signUp.localId, token: signUp.idToken };
const media = createStorageMedia({ ...(emu ? { host: `http://${emu[1]}`, bucket: `${project}.appspot.com` } : { bucket: STORAGE_BUCKET }), auth: async () => who });
const refs = new Map();
for (const [id, data] of plan) refs.set(id, await media.put(id, data)); // written (and readable) before any ref points at it
for (const ref of refs.values()) if (!(await media.url(ref))) throw new Error(`${ref} did not read back`);
// Swap inside the optimistic transaction (retried on conflict) so concurrent writes are never lost.
let swapped = 0;
await state.transact(async (store) => { const st = JSON.parse(await store.getItem(KEY)); swapped = scan(st, refs); await store.setItem(KEY, JSON.stringify(st)); });
console.log(`applied: ${refs.size} objects uploaded as ${who.uid}, ${swapped} fields now refs; state doc ${(await state.transact(async (s) => Buffer.byteLength(await s.getItem(KEY))))} bytes`);
