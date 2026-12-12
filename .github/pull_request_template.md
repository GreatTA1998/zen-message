## Summary

## LOC
CI runs `npm run loc` (owned feature code vs merge-base). Feature net LOC must be **≤ 0**. If growth is required (new native or infra scaffolding), add the `loc-exempt` label or a body line `LOC-EXEMPT: <reason>`. Smell warnings (swallowed catch, magic offsets, setTimeout sequencing, TODO/HACK/FIXME, new files >300 lines, duplicated 8-line blocks) are reported, not failures.
