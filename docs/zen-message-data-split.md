# Design: split `zenExpoState/live` into granular Firestore docs

**Status:** design only — no production migration, no OTA.  
**Context:** Live doc is ~765–774 KB JSON (`users` + `sessions` + everyone’s messages). Every `createCloudApi` call OCC-writes that one doc (`updateTime`, ≤6 retries). Polls, sends, lookups, and cron contend; we are near the 1,048,487-byte string-field cap. Related: store note `zen-message-architecture.md`; open PR #117 (host send + read-only inbox) is a **bridge**, not the end state.

## 1. Today (blob)

| Doc | Contents | Writers |
| --- | --- | --- |
| `zenExpoState/live` | `{ users: { [id]: profile, contacts[], messages[], mode/digest/push… }, sessions: { token→userId }, reports? }` | Any mutate / settle via deviceApi `commit` |
| `zenExpoState/live-schedule` | Gate `nextDueAt` + `rev` | Paired with live commit |
| Firebase Storage | `zen-media:` photos/stickers | Send `offloadMedia` before commit |

In-process routes (`deviceApi`): `POST /v1/session|profile|contacts|friend-request/*|open|notify-all|messages|mode|schedule|push-token|effects/ack|shown|account/delete|block|report`, `GET /v1/person|inbox`, plus `tick` for cron. There is **no** separate message DB — phone and digest cron both use `createCloudApi('live')`.

## 2. Target collections

Keep the **same HTTP/deviceApi surface**. Host (SvelteKit) owns Firestore; old and new clients only talk `/v1/*` (and existing cron). Suggested layout:

| Collection / doc | Holds | Key |
| --- | --- | --- |
| `zenUsers/{userId}` | Profile, mode, schedule, offset, pushToken, identities, blocked, digest cursors, `ruleSince` | 2-digit or legacy 3-char id |
| `zenUsers/{userId}/contacts/{peerId}` | `{ status, notifyAll }` | peer id |
| `zenUsers/{userId}/messages/{messageId}` | One message (body/photo/sticker refs, intent, releaseAt, direction, visible, clientId) | message id / clientId |
| `zenUsers/{userId}/pushOutbox/{id}` | Pending Expo push rows | outbox id |
| `zenSessions/{token}` | `{ userId, at }` | session token |
| `zenReports/{id}` | Report rows (optional; low volume) | report id |
| `zenMeta/live-schedule` | Same gate as today (`nextDueAt`, `rev`) | singleton |
| `zenMeta/migration` | `{ phase, cutoverAt, dualWrite }` | singleton |

Indexes (minimal): messages by `(contactId, createdAt)`; pushOutbox by `dueAt`; sessions TTL optional later.

**Invariant:** media stays in Storage; message docs store only `zen-media:` refs or short text.

## 3. Route → read/write map (after split)

| Route | Reads | Writes |
| --- | --- | --- |
| `GET /v1/person` | `zenUsers/{code}` (exists + firstName) | none |
| `GET /v1/inbox` | user + contacts + recent messages (query / fan-in) | none in steady state; settle only on host/cron |
| `POST /v1/messages` | sender, recipient, friendship | **two** message docs (out + in), optional pushOutbox; never rewrite peer histories |
| `POST /v1/contacts` / friend-request | both users | both `contacts/` docs |
| `POST /v1/session` | identity lookup (query or `identities` index) | `zenUsers` + `zenSessions` |
| `POST /v1/profile\|mode\|schedule\|notify-all\|open\|push-token\|…` | user (+ one contact) | that user / contact doc only |
| Cron `gatedTick` | gate + due pushOutbox / digests | those docs + gate |

Client `api.js` single-flight chain can stay for UI ordering; **contention** moves to per-doc OCC (small docs).

## 4. Zero-downtime migration

Phases (feature flags on host; clients unchanged):

1. **Dual-write (new → blob + granular)** behind host-only writers for mutates (#117-style). Old clients still read blob via host or in-process cloudApi.
2. **Backfill** offline job: read `zenExpoState/live` once; write `zenUsers/*`, subcollections, `zenSessions/*`; verify counts (users, sessions, messages per user). Idempotent upserts by id.
3. **Dual-read:** host assembles inbox from granular docs; on miss, fall back to blob. Compare checksums in staging / one canary account.
4. **Cutover:** host reads granular only; stop dual-write to blob; leave blob frozen as rollback snapshot.
5. **Delete blob** only after all active clients are on host-mediated API and retention window passes (not this PR).

**Old app versions:** Keep serving `deviceApi` shapes over HTTP from the host. In-process phone `createCloudApi` against the blob is deprecated as clients move to host routes (messages first, then inbox/person/contacts). Until cutover, blob remains source of truth for any path still writing it.

**Rollback:** Flip `zenMeta/migration.phase` back to `blob`; resume blob writes from last frozen snapshot + replay host write log if needed. Do not delete `zenExpoState/live` until rollback window ends.

## 5. First implementation slice (later PR — not in this one)

**Slice A (recommended after #117 lands):** Host `POST /api/v1/messages` writes **only** sender/recipient message docs + tiny user touch; inbox poll becomes read-only against granular or blob. Estimate **+400–800** then delete blob message arrays (**net-negative only after delete**). Doing Slice A before host mediation adds risk and LOC — **no code in this PR**.

This PR is **design-only** so Elton can approve collections and migration order before any live rewrite.

## 6. Risks

| Risk | Mitigation |
| --- | --- |
| Dual-write drift | Single host writer; checksum job; no client dual-write |
| Inbox fan-in cost | Cap recent messages per thread; paginate later |
| Identity lookup without scanning all users | Index `provider+subject` on `zenUsers` or side map doc |
| #117 / Crashlytics / ID-migration OTAs | Do not run data migration or OTA from this PR; sequence after host send is stable |
| Near 1 MiB ceiling before cutover | Prefer Slice A (messages out) soon after host writer; media already offloaded |
| Friend merge / absorbSelfDuplicate | Keep as host transaction touching few user+contact docs |

## 7. Approval ask

Approve: (1) collection layout above, (2) host-mediated dual-write → backfill → dual-read → cutover, (3) Slice A = messages out first after #117. Defer: deleting `live`, per-message notify queue (receive-by), client talking to Firestore directly.
