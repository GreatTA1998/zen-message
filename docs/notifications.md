# Zen Message notifications: how they work

**One rule decides everything:** `effectiveDelivery({ override, mode, intent })` in `expo/src/notifications/policy.js`. It checks, in order: **your per-person override** for that sender, then **your global Focus setting**, then the default (Focus ON, no override). Every incoming message goes exactly one of two ways: **push now** or **wait for a digest**. A **digest** is the next wave projected from the per-message `notify` queue: your daily summary for zen, or the receive-by deadline T (worst case).

## 1. Pipeline

```mermaid
flowchart LR
  S[Friend's phone<br/>POST /v1/messages] -->|"effectiveDelivery(override, mode, intent)"| D{push now<br/>or digest?}
  D -->|push now| TX
  D -->|digest| H["hold message<br/>digest.at = next summary time<br/>(your timezone)"] --> TX
  TX[["ONE Firestore commit (precondition)<br/>state doc: message + pushOutbox + pendingEffects + rev<br/>gate doc: nextDueAt + same rev"]]
  TX -->|after commit| X[Expo Push API] --> APNs --> P[Your iPhone 🔔]
  X -->|ok| C[remove outbox entry]
  X -->|fail| R[keep entry, attempts+1]
  CRON["Vercel Cron, every minute<br/>GET /api/cron/digest"] --> G{"gate check (tiny read)<br/>gate.rev == state.rev<br/>and now < nextDueAt?"}
  G -->|yes: nothing due| SKIP[return, big doc not read]
  G -->|"no: due, missing or stale"| FULL["full read + tick:<br/>reconcile held msgs with the rule,<br/>release due digests,<br/>resend outbox > 90 s,<br/>recompute gate"] --> TX
  P -. app opens: run pendingEffects .-> L["arm local 23:05 notice<br/>ack {armedAt}"]
  L -. "digest.at == armedAt<br/>→ platformScheduled" .-> TX
```

```mermaid
sequenceDiagram
  participant F as Friend
  participant DB as Firestore doc
  participant Cron as Cron (every min)
  participant E as Elton's iPhone (JST)
  F->>DB: 22:59 zen → held, digest.at = 23:05 JST (14:05Z)
  F->>DB: same commit: gate.nextDueAt = 23:05 JST
  Cron->>DB: 23:00…23:04 ticks → read gate only (few bytes) → skip
  Cron->>DB: 23:05 tick → gate due → full read, reveal, presented=true, outbox += digest, gate = next (one commit)
  Cron->>E: Expo push "zjf: see you tomorrow" (collapseId zen-digest)
  Cron->>DB: outcome ok → outbox entry removed
  Cron->>DB: 23:06 tick → gate says nothing pending → skip
```

## 2. Decision table

Read top to bottom; the first row that matches wins.

| # | You set… | zen | receive by T (wire: `scheduled`) | realtime |
|---|---|---|---|---|
| 1 | **Get all notifications** ON for this friend (Focus ON *or* OFF, doesn't matter) | **push now, loud** | **push now, loud** | **push now, loud** |
| 2 | Override off, **Focus OFF** ("notified by any message") | **push now** | **push now** | **push now** |
| 3 | Override off, **Focus ON** ("receiving summary at 11:05 pm") | held → **one summary push at your daily time** | **visible now**; notify by T unless a earlier summary / open / social / override satisfies it | **push now** |

The override is stored on **your** contact entry for that friend (`contacts[i].notifyAll`, read through `readOverride`, which also accepts older shapes). Only tapping the friend's avatar again while you are already in their chat writes it (it flips **Get all notifications**; a red star on the avatar means it is on). The Focus toggle writes only `mode`.

Receive-by obligations live in `notify[]` (`pending` → `satisfied`/`notified`). Opening the thread (`POST /v1/open`) marks them `satisfied: seen`. A daily summary that fires before T includes those messages and marks them `satisfied: summary` (no second ping at T). Messages due at the same moment go out together as one push ("2 messages · zjf"). If the phone already set its own local notice, the server shows the messages without a second push.

## 3. Correctness arguments

**No missed notification**
- Every push is written to the user's `pushOutbox` in the **same write** as the message, so the state change and the obligation to notify are saved together or not at all. An entry leaves the outbox only when Expo accepts it (`ok`), or when the token is dead. In that case it moves to `pendingEffects` and shows on the next app open.
- Digests no longer depend on someone having the app open. The server cron releases anything with `digest.at <= now` every minute. A late tick (cron outage) releases late, but never loses anything. Any client write also releases due digests, as before.
- A phone's "I armed it" (`armedAt`) is trusted only for the exact `digest.at` it armed. If a newer, earlier digest replaced it, the server still pushes. The ack removes only the effects the phone actually ran, so work queued in the meantime survives.

**No duplicates**
- A digest is released at most once: `presented: true` flips inside a Firestore write with an `updateTime` precondition. Concurrent ticks conflict, retry, see `presented`, and do nothing. Tested with 3 parallel ticks → 1 push.
- Outbox ids are stable (`msg-<id>`, `digest-<id>`), and enqueueing is idempotent. The cron resends only entries older than 90 s, which leaves the sending phone time to finish.
- The remaining at-least-once retries (a crash after Expo accepted but before the "ok" write) carry the same APNs **collapse id**, so iOS *replaces* the banner instead of stacking a second one. The digest push uses `zen-digest`, the same id as the local 23:05 notice, so the two can't both show.

**Your per-person override always wins over Focus**
- Precedence lives in one pure function; row 1 returns before `mode` is even read, so for an override sender both Focus values give the identical answer (unit-tested for every Focus × override × intent combination).
- The Focus toggle (`/v1/mode`) never writes contacts, and account merges carry the override over; tested by flipping Focus ON/OFF five times with sends in between.
- The rule is applied again on the server, not only on the sender's phone. Every commit by current code and every due cron tick runs `reconcile`, which re-checks waiting messages against your **current** settings. If you turn the override on later, messages already held for the summary push now. If a friend's phone runs an old build that ignored the override (held the message) or showed a Focus-OFF zen message silently, the cron pushes it within about a minute. Messages already pushed by that old build (timely or override) are only marked, not pushed again. `nextDueAt` is 0 while anything needs reconciling, so the gate never skips it. An old build's write also makes the gate stale, which forces a full read.
- `reconcile` is idempotent: handled messages are revealed or stamped with `rule`. History from before the reconciler first ran (`ruleSince`) is never re-notified.

**Correct timezone**
- The summary time is computed in the **recipient's** zone: `offsetMinutes` = `getTimezoneOffset()` (JST = −540). 23:05 JST = **14:05Z**, and 00:30 JST counts as the JST day even though in UTC it is still the previous day. Month and year rollovers are tested.
- A request without `?offset` (e.g. the ID lookup) used to set the zone to **UTC** (`Number(null) === 0`), which moved 23:05 to 08:05 the next morning. Now only an explicit integer in [−840, 840] counts.
- If the zone really changes (travel or DST), held zen messages are re-anchored (`rezone`) to the first summary time after they arrived, in the new zone. This is idempotent.

**The gate never delays a due notification**
- The gate doc holds `nextDueAt` = min(unpresented `digest.at`, outbox retry times) over all users. That is exactly the work `tick` can do, since releasing and retrying are its only time-driven jobs.
- It is written **in the same atomic commit** as every write of the state doc made by current app code. Both docs carry the same new random `rev`, so a matching `rev` means the gate was computed from exactly the current state. A writer that hands over only the JSON (legacy blob tooling / emulator seeds) gets the gate computed from that JSON; if it can't be parsed the gate says "due now".
- The cron skips only if `gate.rev == state.rev` **and** `now < nextDueAt` (or nothing is pending). Any other case (gate missing, `rev` mismatch because an old app build or a manual edit wrote the state alone, or something due) does a full read, runs the normal tick, and rewrites the gate in the same commit. So a skip happens only when no work is due; at worst the gate is early, never late.
- Concurrency is unchanged: the gate check is read-only, and the release commit is still guarded by the state doc's `updateTime` precondition.

**Summary job: idempotent, at-least-once**
- `tick(now)` is a pure function of the saved state. It writes only when something became due, it is safe to retry or run concurrently, and it cannot fire early because `now < digest.at` means no-op. If a write fails, the next minute retries; if a send fails, the outbox retries (max 8 attempts, then the message shows in-app on next open).

**Cost:** an idle minute reads the gate doc (about 100 bytes) plus only the state doc's `rev` field (field mask), instead of the full ~757 KB state. A full read happens only in a minute where something is due, or once after an old build has written the state.

## 4. Code map
Everything about *whether* and *when* a message notifies is in `expo/src/notifications/`. Those are pure functions: state in, `{ state, effects }` out, no I/O, and `now` is always passed in. The other files only load, call those functions, save, and send.

| File | Owns | Invariant it guarantees |
|---|---|---|
| `notifications/policy.js` | `effectiveDelivery`, `readOverride`, `overrideFor`, `starKind` | First match wins: override → Focus → default. With override `all`, `mode` is never read. Unknown or old override shapes read as default. |
| `notifications/time.js` | `nextDaily`, `scheduledChoices`, `parseOffset` | Times are in the recipient's zone. `nextDaily` is always after `now`. A missing offset never means UTC. |
| `notifications/schedule.js` | `receive`, `setMode`, `setSchedule`, `rezone`, `release`, `shown`, plans | `digest` is the earliest held moment, or null when nothing is held. It is released once. If the phone armed exactly that moment, the release only reveals; otherwise it pushes once. |
| `notifications/reconcile.js` | `reconcile`, `settle` | Re-applies the rule with current settings: a held message the rule now says to push is pushed once; old-build silent messages are fixed. It is idempotent, and history before `ruleSince` is never re-notified. |
| `notifications/outbox.js` | `queueEffects`, `ackEffects`, `applyPushOutcome`, `staleOutbox` | A push leaves the outbox only when Expo accepts it or the token is dead (then it shows in-app). Ids are stable, so retries are idempotent. Un-acked device effects are never dropped. |
| `notifications/gate.js` | `nextDueAt`, `gateVerdict` | `nextDueAt` is never later than the real first due moment. The cron skips only on a fresh gate (same `rev`) with nothing due. |
| `delivery.js` | message validation, `deliverMessage`, UI phrasing | Builds both copies of a message and hands the recipient's copy to `receive`. |
| `deviceApi.js` | HTTP-like API over one state doc | Every write runs `settle` for every user, then routes effects through `queueEffects` in the same commit. |
| `cloudApi.js` | Firestore transaction, gate doc, Expo send, outcome write-back; optional Firebase Storage media (`options.media`) | State and gate are written in one precondition commit. Pushes go out only after the commit. |
| `expoPush.js`, `src/lib/digestCron.js`, `src/lib/expoPushProxy.js` | Expo wire format; cron and proxy HTTP adapters | They never decide anything; they only transport. |

Tests target the pure modules directly: `notifications/policy.test.js`, `override.test.js`, `notifications.test.js`, and `delivery.test.js` through `testing/reduce.js`, a test-only facade over `schedule.js`.

## 5. Needs a real device / deploy
iOS banner and sound, the APNs credentials in EAS, the local `DATE` notice firing while the app is closed, and Vercel Cron actually running every minute (that needs the Pro plan). Everything else is covered by `expo/src/override.test.js` (override × Focus × intent matrix, stored-data shapes), `expo/src/notifications.test.js` (decision table, timezone) and `expo/src/notifications.e2e.test.js` (full pipeline against the Firestore emulator).
