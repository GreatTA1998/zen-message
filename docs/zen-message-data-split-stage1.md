# Stage 1: projection + live backup + dry-run (flags off)

Implements the first code slice of `docs/zen-message-data-split.md` **without** writing granular Firestore docs or changing runtime reads/writes.

## What landed

| Piece | Role |
| --- | --- |
| `expo/src/splitState.js` | Pure project / plan / assemble helpers + `SPLIT_FLAGS` (all `false`) |
| `expo/src/splitState.test.js` | Unit coverage for projection + round-trip assemble |
| `expo/scripts/backup-zen-live.mjs` | Read `zenExpoState/<doc>`, write `.migration-backups/*.json` (+ meta) |
| `expo/scripts/backfill-split-dry-run.mjs` | Count paths that a later backfill would upsert; optional `--write-report` |

## Commands

```bash
cd expo
node scripts/backup-zen-live.mjs --doc live
node scripts/backfill-split-dry-run.mjs --doc live
node scripts/backfill-split-dry-run.mjs --from ../.migration-backups/<file>.json --write-report /tmp/split-plan.json
npm test   # includes splitState.test.js
```

## Safety rails

- No dual-write / dual-read / cutover code paths enabled (`SPLIT_FLAGS.* === false`).
- Scripts never write Firestore; dry-run refuses to run if a flag is unexpectedly on.
- Backups land under gitignored `.migration-backups/`.
- Does **not** touch #117 host-send files or #120 hotfix paths.
- Production migration / EAS Update for split behavior is **not** this stage.

## Next (Stage 2+)

Host dual-write of messages after #117 is stable; then apply backfill behind flags with rollback to blob.
