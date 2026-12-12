This is an Expo/React Native mobile application. Prioritize mobile-first patterns, performance, and cross-platform compatibility.

## Expo has changed — do not trust your training data

Expo ships breaking changes every SDK release. APIs you remember are likely renamed, moved, or removed. Before writing any code that touches an Expo, EAS, or React Native API:

1. Read the major version of the `expo` package in `package.json`.
2. Fetch the matching versioned docs: `https://docs.expo.dev/versions/v<major>.0.0/`
3. For anything else, fetch https://docs.expo.dev/llms.txt — an index of all Expo docs with corrections to common LLM misconceptions. Follow its links to the specific page you need; never answer from memory.

## Commands

Use `bunx` instead of `npx` if the project uses bun (`bun.lock` present).

```bash
npx expo install <package>  # ALWAYS use instead of npm/yarn/pnpm/bun add — resolves SDK-compatible versions
npx expo start              # start the dev server
npx expo lint               # lint
npx tsc --noEmit            # typecheck
npx expo-doctor             # diagnose dependency and config issues
npx expo install --fix      # fix incompatible package versions
./scripts/verify-signin-sim.sh   # iOS Simulator Google/Apple sign-in smoke (needs Maestro + Java)
# SKIP_BUILD=1 ./scripts/verify-signin-sim.sh   # reuse an already-installed sim build
./scripts/verify-sending-sim.sh  # throwaway A→B friends; real UI send / relaunch Sending… check
# node scripts/seed-sim-friends.mjs --cleanup
```

**Native ABI (TF15–17):** precompiled `ExpoImageManipulator` referenced symbols missing from `ExpoModulesCore`/`ExpoModulesJSI`. Photo resize uses `expo-image-manipulator`, source-built: `expo-build-properties` sets `ios.usePrecompiledModules: false` for all profiles. A JS bundle that imports the module must only run on a binary that contains it. Runtime is `fingerprint` (#161), so a native-module change gets its own runtime and older TestFlight builds do not receive that OTA. Before TestFlight submit: `npm run check:native-abi -- path/to.app|.ipa` (Mach-O `@rpath` check) + Release launch (`r26:gate`). CI: `npx expo install --check`. After any ASC upload, the EAS workflow `.eas/workflows/testflight-public.yml` (trigger `app_store_connect.build_upload: complete`) adds the build to the external `Public` group, submits Beta App Review, and pushes `native-runtime.json` to `main` (EAS secret `ZEN_GH_TOKEN`).

Run lint and typecheck before declaring any task done.

## Navigation & Routing

- Use **Expo Router** for all navigation. Routes live in `src/app/` — every file there is a screen, `_layout.tsx` files define navigators. Keep non-route code (components, hooks, utils) outside `src/app/`.
- Import `Link`, `router`, and `useLocalSearchParams` from `expo-router`.
- Docs: https://docs.expo.dev/router/introduction.md

## Building with EAS

Use EAS to build, sign, and submit the app in the cloud (`eas build`, `eas submit`) and to ship over-the-air updates (`eas update`) — no local Xcode or Android Studio required. Run EAS CLI as `bunx eas-cli <command>` in Bun projects, or `npx eas-cli@latest <command>` otherwise; substitute that for bare `eas` in docs examples.
Docs: https://docs.expo.dev/eas/index.md

**R19/R20 hard rule:** never ship production OTA without a SHA-matched gate stamp. On Mac: `npm run sim:gate` → `npm run ota:gate` → `npm run eas:update -- -m "Fixes time wheel not saving"`. The `-m` title is mandatory: one user-facing line (not a commit message). It is baked into `extra.updateTitle` and shown on the update snackbar. CI `ota:gate:ci` also runs R20 (`check-firestore-indexes.mjs`: app query shapes ↔ `firestore.indexes.json`; emulators invent indexes). Do not call bare `eas update`. Interface: store `internal/zen-message/sim-rig.md`. Fast lane, UI-only merged main tip with green `export-boot-smoke`: `OTA_FAST_LANE=1 npm run eas:update -- -m "title"` skips the `.ok` stamp and prints `fast lane, no sim gate`; never for auth, data, native, or rules.

## Rules

- If `ios/` and `android/` directories do not exist, they are generated (Continuous Native Generation). Never create or edit them by hand — configure native behavior in `app.json` and config plugins.
- Expo Go only includes its bundled native modules. After adding a library with native code, the app needs a development build: `npx expo run:ios|android` locally, or `eas build --profile development`.
- Prefer recommended Expo modules over third-party libraries, and check your available skills before adding dependencies. Docs: https://docs.expo.dev/versions/latest/index.md
