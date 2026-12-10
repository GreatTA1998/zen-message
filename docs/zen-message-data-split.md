# Zen Message data model: from one shared doc to per-user mailboxes

**Status:** design + first slice (read-only tooling). Supersedes the layout in #121 and the Stage 1 tooling in #122.

## 0. Facts that drive the design (live, 2026-12-10)

- Everything lives in one Firestore doc, `zenExpoState/live`: 770 KB of JSON (cap 1,048,487 B) holding 52 users, 135 messages and every session token.
- Every open app polls it every 4 s, every send rewrites it (optimistic concurrency, 6 retries), and the cron reads it every minute. That doc is the global hot spot behind the stuck-sending and version-mismatch bugs.
- Without messages a user is under 2.3 KB. A message is 226 B median, 191 KB worst case (old inline photos).
- **Firestore rules allow only the blob.** Since 2026-12-10 (#124), the public app key can still get and write `zenExpoState/live`, `live-schedule` and `media-*` in the exact field shapes installed bundles use; everything else is denied. Until S5, anyone with the key can still read every message and raw session token, and write the blob, because every installed bundle does exactly that.
- Installed JS bundles from before the host API talk to Firestore directly. `expo-updates` applies a new bundle only on the next cold launch (`ON_LOAD`), so old bundles keep running for days.

## 1. Entities

| Entity | Owner | Target home |
| --- | --- | --- |
| User: profile, Focus mode, summary time, offset | user | `zenUsers/{id}.json` |
| Identity (`provider:subject`, email) | user | `zenUsers/{id}.identityKeys`, `.email` |
| Session | user | `zenUsers/{id}.sessionKeys`: SHA-256 of each token; raw tokens are never stored |
| Device and push token (one phone, one owner) | user | `zenUsers/{id}.pushToken` |
| Contact edge or friend request (`pending-in`, `pending-out`, `active`, `notifyAll`, `readAt`) | each side | `json.contacts[]`; both sides are written in one transaction |
| Peer card (name, avatar, summary clock) | peer | `zenUsers/{id}.cards[peer]`, a denormalized copy so an inbox never reads another user |
| Block | blocker | `json.blocked[]` |
| Conversation (1:1) | none | implicit: `zenMessages where ownerId == me and peerId == peer` |
| Message plus idempotency key | each mailbox | `zenMessages/{ownerId}_{messageId}`: one copy for the sender and one for the recipient, owned by the explicit `ownerId` field. `messageId` is the client's `clientId`, so a retry is a no-op |
| Notify queue (summary, receive-by, held) | recipient | `json.digest` today; `json.notify[]` when receive-by ships. `zenUsers/{id}.dueAt` is the earliest pending moment |
| Push outbox and device effects | recipient | `json.pushOutbox[]` and `json.pendingEffects[]`; retries feed `dueAt` |
| Report | reporter | `zenReports/{id}` (host only) |
| Media | uploader | Storage `media/{uid}/…` (unchanged) |

## 2. Access patterns and target cost

| Path | Frequency | Target |
| --- | --- | --- |
| Poll inbox | every 4 s per open app | 1 read: the session key finds the user's own doc. If `rev` is unchanged, return `unchanged`; otherwise also query `zenMessages where ownerId == me and updatedAt > since` |
| Send | per message | One transaction. Read sender, recipient and `zenMessages/{me}_{clientId}`. Write 2 message docs and 2 user docs. Contention is limited to that pair of users |
| Lookup by ID | add flow | 1 get of `zenUsers/{code}` |
| Add, accept, decline, block | rare | One transaction over 2 user docs. Block also deletes both threads with one `peerId == me` query and one `ownerId == me and peerId == them` query |
| Mark read or open a thread | per open | 1 write to the user's own `contacts[peer].readAt`. This also satisfies receive-by's "seen" |
| Daily summary, receive-by, push retry | cron, once a minute | 1 query, `zenUsers where dueAt <= now`, then a 1-doc transaction per due user plus the messages it reveals |
| Sign in | rare | Query `identityKeys array-contains`, falling back to `email ==` |
| Register push token | per launch | Write the user's own doc. Query `pushToken ==` to clear the previous owner |
| Change profile or summary time | rare | Write the user's own doc, then fan out `cards[me]` to each contact |
| Delete account | rare | Delete `zenUsers/{me}` and `zenMessages where ownerId == me`. For each contact, remove the edge; `peerId == me` finds their copies |

**Invariant:** a user's inbox is a function of that user's documents only (`zenUsers/{me}` and `zenMessages where ownerId == me`). No hot path touches a doc that other users' polls touch.

## 3. Alternatives

| | A. Per-user aggregate | **B. Per-user mailbox (recommended)** | C. Per-conversation thread |
| --- | --- | --- | --- |
| Layout | `zenUsers/{id}` holds everything, messages included | Small `zenUsers/{id}` plus flat `zenMessages/{ownerId}_{msg}` (a copy per mailbox) | `zenThreads/{a_b}` plus `zenThreads/{a_b}/messages/{msg}` (single copy) plus `zenUsers/{id}` for notification state |
| Poll | 1 read, but the whole history comes down on every change | 1 read when idle; on change, a delta query | User doc plus `members array-contains` plus a collection-group query (composite indexes) |
| Send | 2-doc transaction | 4 writes in one transaction | 3 writes, but recipient-only state sits on a shared doc |
| Growth | Unbounded per doc (PPX's slice is already 526 KB) | Bounded user doc; history scales by doc count | Bounded |
| Fit with today's code | Highest | High: `users[id]` maps to the user doc and `users[id].messages[]` to `ownerId == id`, so the rule and notification code stays | Low: notification and visibility state is per recipient, across threads |
| Security | Path = owner | `ownerId` field = owner | Membership check per thread |

**Recommendation: B.** It maps 1:1 onto today's per-user state, so the pure rule and notification code moves unchanged. Every hot path is one doc or one query. The only cost is a second ~226 B copy of each message. A runs into the same size wall it is meant to remove. C pays query and index costs for group chat, which Zen Message does not do.

**Flat collections vs subcollections for B.** Both keep one copy per mailbox, because every per-recipient field (`visible`, `releaseAt`, `rule`, read state, block and delete) differs between the sender's and recipient's copy. One shared message doc would need per-recipient maps plus a `participants array-contains` composite index, and would force a pairing migration. Flat wins on the rest or ties:

| | `zenUsers/{id}/messages/{msg}` | **`zenMessages/{ownerId}_{msg}` (chosen)** |
| --- | --- | --- |
| Delta poll `updatedAt > since` | automatic single-field index | 1 composite index `(ownerId, updatedAt)` |
| "Copies about me" (block, delete account) | collection-group index on `contactId` | plain `peerId == me` query |
| Deleting a user | the subcollection survives unless deleted separately | `ownerId == me` query, nothing hidden |
| Rules | path match | `resource.data.ownerId == request.auth.uid`, an explicit field |
| Cost, migration | same reads, writes and projection | same; the doc id carries the owner because both copies share the `clientId` (Zen IDs never contain `_`) |

The `zen` prefix stays because this Firebase project still holds the 2023 web app's `users` (7 docs) and `chats` (8 docs) collections.

## 4. Target layout (B)

```text
zenUsers/{userId}
  json          user state without messages (profile, mode, dayHour/dayMinute, offsetMinutes, contacts[], blocked[],
                digest | notify[], pendingEffects[], pushOutbox[], ruleSince)
  rev           changes whenever this user's inbox changes (poll short-circuit)
  dueAt         earliest scheduler work for this user; null when idle (cron query)
  pushToken, email, identityKeys[], sessionKeys[], cards{}      derived lookup fields
zenMessages/{ownerId}_{messageId}
  json          the message as today (direction, contactId, body, zen-media refs, intent, createdAt, visible, releaseAt, rule)
  ownerId, peerId, visible, updatedAt                            derived (mailbox, thread, held set, incremental poll)
zenReports/{reportId}
index: zenMessages (ownerId ASC, updatedAt ASC); every other query is equality-only on single-field indexes
```

Derived fields are computed only by `expo/src/mailbox.js` (`projectUser`) from `json`. Nothing else edits them.

## 5. Ownership and security

- Clients never touch app data in Firestore. From S1, the current bundle calls only the host. From S5, the rules enforce it.
- The host (Vercel routes) authenticates as the Firebase Admin service account (`FIREBASE_SERVICE_ACCOUNT`, `src/lib/serviceAccount.js`), which bypasses the rules. It accepts `Authorization: Bearer <session token>` and looks the token up by its hash.
- Sign-in: `/v1/session` trusts the client's `{provider, subject, email}` and falls back to an email match. That is no weaker than today's open blob, but once S5 locks the blob it is the only gate, so S1b makes the host verify the Apple identity token or Firebase ID token first.
- Now: `firestore.rules` is the interim lock above, so `zenUsers` and `zenMessages` are host-only from the first shadow write. At S5 the blob rules go and the file becomes the target below.
- Target rules (the owner-read line is needed only for S6 realtime):

```text
match /databases/{db}/documents {
  match /zenUsers/{uid} { allow get: if request.auth.uid == uid; }
  match /zenMessages/{id} { allow read: if request.auth.uid == resource.data.ownerId; }
  match /{path=**} { allow read, write: if false; }
}
```

- Storage rules stay as they are; media is already owner-scoped.

## 6. Realtime vs polling

- **Now:** polling goes through the host, and an idle poll costs 1 read (the `rev` check) instead of 770 KB. That is about 900 reads per hour per open app.
- **S6, optional:** the host mints a Firebase custom token (uid = Zen ID), and the app listens with `onSnapshot` on `zenUsers/{me}` and `zenMessages where ownerId == me`. Polling backs off to 60 s as a fallback. Writes stay on the host.

## 7. Staged migration

Each stage is one small PR. Before automerge on green, each stage is verified on the Mac simulator: send, inbox, ID lookup, add contact, and an old native build. EAS Update runs only when client code changes. Every production write stage first backs up the blob with `node expo/scripts/mailbox-plan.mjs`.

**Detecting old bundles:** host blob commits add a `writer: "host"` field. An old bundle's commit replaces the whole doc (it sends no update mask), so a missing marker means an old bundle wrote.

| Stage | Change | Old bundles | Dual-write / backfill | Rollback | Deleted |
| --- | --- | --- | --- | --- | --- |
| **S1 Host is the only writer** (OTA, #125 with S1b, supersedes #117) | Every `/v1/*` route is served at `/api/v1/*`. The app calls only the host, and polls are read-only. The blob stays the source of truth | Unaffected | none | Republish the previous OTA | Firestore and deviceApi drop out of the app bundle |
| **S1b Verified sign-in** (part of #125) | The app sends its Apple identity token or Firebase ID token to `/v1/session`, and the host verifies it against the issuer's keys (Apple: audience = bundle ID; Firebase: `securetoken`) and takes provider, subject and email from the claims. Enforced from the start, because the route never ships without it | Unaffected (they sign in on the blob) | none | Republish the previous OTA | Trusting the client's identity |
| **S2a Lookup from zenUsers** (host only, no OTA; pulled forward from S2/S3) | Each host blob commit stamps the marker and also writes, in the same atomic commit, every `zenUsers` doc whose projection changed. A missing marker makes the next host transaction (the cron within a minute) rewrite them all. `GET /v1/person` answers a hit from the caller's `sessionKeys` query plus one `zenUsers` read; a miss or an unknown session reads the blob. Add-contact still writes the blob | Unaffected: their writes are healed within a minute, and until then a renamed or deleted user can show their old name | Atomic dual-write; the first host commit is the backfill | Revert the PR; the docs sit unused | Blob reads on lookup hits |
| **S2 Shadow mailbox** | `zenMessages` joins the S2a dual-write and heal. Backfill runs the same projection over the whole blob, and the heal checks per-user hashes | Unaffected | Atomic dual-write, idempotent backfill | `ZEN_DATA_PHASE=blob`: stop shadowing; the docs sit unused | #122 leftovers |
| **S3 Read flip** | Inbox, person and lookups read `zenUsers` (with the `rev` short-circuit). Writes are unchanged | Unaffected: their writes are healed within 1 minute | Still dual | Set the phase back to `shadow` | Blob reads on poll |
| **S4 Write flip** | `zenUsers` becomes the source of truth, with optimistic concurrency per doc. The cron becomes the `dueAt` query. The blob is backed up and frozen. Grace period: the cron copies old-bundle blob writes (new messages and edges) into `zenUsers`. Gate: no old-bundle write for 7 days | Their sends are still delivered; they see replies after a relaunch | Final backfill; `assembleBlob` can rebuild the blob | Rebuild the blob from docs and flip the phase back. Sessions created after the freeze must sign in again | Blob `transactRaw`, `gate.js` and `live-schedule`, the global `settleAll` / `staleOutbox` / identity scans, the reconcile branch for old senders |
| **S5 Lock** | Rules deny all client access. Export the blob, then delete it after 30 days | Old bundles must relaunch (the OTA applies) | none | Revert the rules | Grace ingest, blob docs, API-key REST path, split tooling |
| **S6 Realtime and receive-by** (OTA) | The approved receive-by `notify[]` queue replaces `digest` as the primitive. Listeners are optional | none | none | Feature flag | Digest as source of truth |

Code-size direction: deviceApi keeps its route handlers and pure rules. Storage goes from "load the whole world, mutate, save" to "load the 1–2 users a route names (plus held messages), mutate, commit those docs". Global loops become queries. Net LOC turns negative at S4 and S5, when the blob, gate and scan code is deleted.

## 8. First slice (this PR): read-only tooling for layout B

- `expo/src/mailbox.js`: `projectBlob` / `projectUser` (blob → `zenUsers` and `zenMessages` docs, with sessions hashed and peer cards, `dueAt`, `ownerId` and `peerId` derived) and `assembleBlob` (the inverse, used for rollback). It replaces #122's `splitState.js`, which targeted the old layout.
- `expo/scripts/mailbox-plan.mjs`: backs up the blob, prints doc counts, the largest docs and any ID problems, and checks the round trip. It never writes Firestore and replaces #122's two scripts.
- Live result: 52 `zenUsers` docs (largest 2.3 KB), 135 `zenMessages` docs (largest 191 KB), 0 invalid or duplicate IDs, 0 orphan sessions, and the projection assembles back to identical users.

## 9. Decisions for Elton

1. Approve **B** (per-user mailbox) over A and C.
2. Policy for old bundles after S5: a bundle that has not relaunched in 30 days can no longer write; relaunching applies the update.
