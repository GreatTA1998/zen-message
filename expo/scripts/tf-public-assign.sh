#!/usr/bin/env bash
# Post `eas submit`: assign the ASC build to Public TestFlight and wait until installable.
# Usage: ./scripts/tf-public-assign.sh <eas-build-id|asc-build-id|build-number>
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
# Ensure @expo/apple-utils is resolvable (pulled by eas-cli).
npx --yes eas-cli@latest --version >/dev/null
exec node "$ROOT/scripts/tf-public-assign.mjs" "$@"
