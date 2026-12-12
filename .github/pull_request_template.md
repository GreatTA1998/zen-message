## Summary

## LOC
CI runs `npm run loc` (owned feature code vs merge-base). Feature net LOC must be **≤ 0**. If growth is required (new native or infra scaffolding), add the `loc-exempt` label or a body line `LOC-EXEMPT: <reason>`. Warnings (swallowed catch, magic `left`/`top` offsets) are reported, not failures.
