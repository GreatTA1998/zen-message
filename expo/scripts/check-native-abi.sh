#!/usr/bin/env bash
# Post-build gate: Mach-O two-level @rpath missing-symbol check (TF15–17 dyld class).
# Static-linked apps (no broken dynamic Expo frameworks) PASS.
# Usage: ./scripts/check-native-abi.sh <ZenMessage.app|build.ipa>
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
exec python3 "$ROOT/scripts/check-native-abi.py" "$@"
