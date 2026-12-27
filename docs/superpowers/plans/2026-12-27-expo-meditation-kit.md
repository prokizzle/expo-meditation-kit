# Expo Meditation Kit Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Cut the reusable audio, player, playback, catalog and health code out of `becomingone` into `prokizzle/expo-meditation-kit`, a five-package npm workspace that builds, tests and packs without any BecomingOne, Firebase, Supabase or Sentry code.

**Architecture:** One repo, history carried over with `git filter-repo`. Two native Expo modules (`expo-module-scripts`) and three TypeScript libraries (`tsup`) under `packages/`. App-specific services (storage, error reporting, URL signing, app lifecycle, audio engine) are injected through small interfaces. A minimal `apps/example` Expo app proves the native modules build and hosts the Android unit tests.

**Tech Stack:** npm workspaces, Expo ~58.0.19, React Native 0.88.0, React 19.3.0, TypeScript ~6.0.3, Jest ~30.5.2 + jest-expo ~58.0.12, zustand ^5.0.15, reselect ^5.3.0, tsup, expo-module-scripts (SDK 58), changesets, Tuist (Swift tests), Gradle (Kotlin tests), biome 2.6.4.

**Spec:** `docs/superpowers/specs/2026-12-27-expo-meditation-kit-design.md`

Scope: this plan is the kit only. The app template (`meditation-app-template`) and the move of the 12 existing npm packages to `@prokizzle` are separate plans. SAT is tracked in a private app repo#2.

Code map used to write this plan (read it for line-level detail): `/private/tmp/claude-501/s/773427866180/scratchpad/kitmap/{native,playback,catalog,infra}.md`. It describes `becomingone` at commit `eb8e788`.

## Global Constraints

- License AGPL-3.0-only, copyright Nick Prokesch, for the repo and all five packages. LICENSE text identical to `prokizzle/meditation-studio`'s (sha256 starts `0d96a4ff68ad`).
- Package names, exactly: `@prokizzle/expo-meditation-audio`, `@prokizzle/expo-meditation-player`, `@prokizzle/meditation-playback`, `@prokizzle/meditation-catalog`, `@prokizzle/meditation-health`. All start at `0.1.0`.
- Peer dependencies are ranges around Expo `~58.0.19`, React Native `0.88.0`, React `19.3.0`; never `*`.
- No `feelingmindful`, `FeelingMindful`, `becomingone`, `BecomingOne`, `example`, `Example`, `bo-` storage keys, IFS terms (`Internal Family Systems`, `IFS`, `protector`, `exile`, `firefighter`, `Self-energy`, matched as whole words) or `com.feelingmindful.*` identifiers anywhere in the tree. Neutral identifiers use the prefix `dev.prokizzle.` (bundle ids) or `expo.modules.meditation*` (Android namespaces, loggers).
- The libraries import no Firebase, Supabase, Sentry, expo-router, theme, `expo-crypto` or AsyncStorage. Anything app-specific is injected.
- No behavior change: every ported test keeps its assertions; only names, imports and injection change.
- Commits under Nick Prokesch <nick@prokes.ch>. Work on branch `build`; never commit on `main` (a hook blocks it; never use `ALLOW_MAIN_COMMIT`). Never push, publish, create repos or run `npm login`/`npm publish`; Task 9 asks Nick first.
- No npm token in the repo or GitHub secrets. Changesets bumps versions in CI; publishing is local.
- `.npmrc` keeps `legacy-peer-deps=true` (it is required by the Expo 58 dependency tree, as in `becomingone`).

## Review Focus

1. A catalog served from a bundled asset or `file://` base URL: relative `audio/<sha256>.mp3` paths resolve against it, as they do for HTTPS. Test in Task 2.
2. Two apps or two catalogs on one device: the reader cache is keyed per catalog name, so one never serves the other's cached JSON. Test in Task 2.
3. Corrupt or old persisted playback state at startup: the store starts empty (or migrates) and never throws. Test in Task 4.
4. An app that passes no reporter: the playback manager works with a no-op reporter and does not throw. Test in Task 4.
5. A config plugin applied twice (prebuild run again): entitlements, usage strings, background modes and Health Connect declarations appear once. Tests in Tasks 3 and 5.

---

### Task 1: Repo, history and workspace skeleton

**Files:**
- Create: `package.json`, `.npmrc`, `tsconfig.base.json`, `biome.json`, `tools/biome/package.json`, `jest.config.js`, `babel.config.js`, `mise.toml`, `.gitignore`, `LICENSE`, `README.md`, `packages/*/package.json` for the three TS libraries
- Move (by history rewrite): see Step 2

**Interfaces:**
- Produces: the workspace layout every later task uses: `packages/expo-meditation-audio`, `packages/expo-meditation-player`, `packages/meditation-catalog`, `packages/meditation-health`, `packages/meditation-playback`; root `npm test` runs every package's Jest project; `npm run typecheck` runs `tsc -b`.

- [ ] **Step 1:** Move `~/repos/expo-meditation-kit/docs` to the scratchpad, remove the empty folder, and `git clone https://github.com/prokizzle/becomingone ~/repos/expo-meditation-kit`.
- [ ] **Step 2: Rewrite history** to keep and rename only these paths (one `git filter-repo --force` call with `--path` and `--path-rename`, then a second with `--invert-paths --path-glob '*/build/*' --path-glob '*/node_modules/*' --path-glob '*/internal/module_scripts/*'`):

| From | To |
|---|---|
| `packages/meditation-audio/` | `packages/expo-meditation-audio/` |
| `packages/meditation-popup/` | `packages/expo-meditation-player/` |
| `src/catalog/` | `packages/meditation-catalog/src/` |
| `src/supabase/mappers.ts`, `src/supabase/mappers.test.ts` | `packages/meditation-catalog/src/` (same names) |
| `src/firebase/firestore.ts` | `packages/meditation-catalog/src/types.ts` |
| `src/playback/` | `packages/meditation-playback/src/` |
| `plugins/withHealthConnectPermissions.js`, `.test.ts` | `packages/meditation-health/plugin/` (same names) |

- [ ] **Step 3:** `git switch -c build`. Restore `docs/`. Copy LICENSE from `~/repos/meditation-studio/LICENSE` and check `shasum -a 256 LICENSE` starts `0d96a4ff68ad`.
- [ ] **Step 4:** Root `package.json`: `"private": true`, `"workspaces": ["packages/*", "apps/*"]`, `"license": "AGPL-3.0-only"`, scripts `test` (`jest`), `typecheck` (`tsc -b`), `lint` (`tools/biome/node_modules/.bin/biome lint packages`), `build` (`npm run build --workspaces --if-present`). Dev dependencies at the versions in Tech Stack plus `babel-jest ^30.5.2`, `@babel/core ^7.29.7`, `babel-preset-expo ^58.0.20`, `jsdom ^30.1.1`, `react-test-renderer 19.3.0`, `@types/jest 30.0.0`. `jest.config.js` has one project per package (`displayName` = package folder; `unit` shape: babel-jest, jsdom, `transformIgnorePatterns: []`) and `moduleNameMapper` `'^@prokizzle/(.*)$': '<rootDir>/packages/$1/src'`. Copy `biome.json` and `tools/biome/` from `becomingone` with includes changed to `packages/*/src/**` and `packages/*/plugin/**`. `mise.toml`: node `22`.
- [ ] **Step 5:** Delete from `packages/meditation-playback/src`: `PlayerRoute.tsx`, `MiniPlayerHost.tsx`, `MiniPlayerHost.test.tsx`, `playerRouteWiring.test.ts`, `chunkUrl.ts`, `chunkUrl.test.ts`, `resignOnFailure.ts`, `resignOnFailure.test.ts` (UI and storage-URL signing stay in apps). Delete from `packages/meditation-catalog/src`: `content.ts`, `staticCatalogInstance.ts` (app wiring).
- [ ] **Step 6: Verify:** `npm install` succeeds; `git log --oneline | wc -l` is above 50; `ls packages` lists exactly the five folders; `git grep -l "PlayerRoute\|MiniPlayerHost" -- packages` returns nothing.
- [ ] **Step 7: Commit:** `chore: start expo-meditation-kit from becomingone's history`.

### Task 2: `@prokizzle/meditation-catalog`

**Files:**
- Create: `packages/meditation-catalog/{package.json,tsconfig.json,tsup.config.ts}`, `src/index.ts`, `src/floor.ts`, `src/floor.test.ts`, `fixtures/catalog.json`, `src/fixture.test.ts`
- Rename: `staticCatalog.ts`→`parse.ts`, `staticCatalogClient.ts`→`reader.ts`, `staticContent.ts`→`content.ts` (and their tests)
- Modify: `types.ts` (from Firestore types), `mappers.ts`

**Interfaces:**
- Produces (exported from `src/index.ts`):
  - types `ChunkFunction`, `Meditation`, `Chunk`, `Course`, `Talk`, `CourseSession`, `TimestampLike`, row types `MeditationRow`, `ChunkRow`, `CourseRow`, `TalkRow`, `CourseSessionRow`
  - `CATALOG_SCHEMA = 1`; `parseCatalog(json: unknown, catalogUrl: string, options: { catalog: string }): Catalog`; `class CatalogError extends Error` (name `CatalogError`, messages prefixed `catalog: `)
  - `createCatalogReader(deps: { url: string; catalog: string; fetch: CatalogFetch; storage: CatalogStorage; timeoutMs?: number }): CatalogReader` with `read(): Promise<Catalog>`; cache key `meditation-catalog:v1:<catalog>`; default timeout `10_000`
  - `createCatalogContent(read: () => Promise<Catalog>, floor: ChunkFloor): CatalogContent` (methods as today: `listMeditations`, `getMeditation`, `getChunksForMeditation`, `listCourses`, `getCourse`, `listCourseSessions`, `getTalk`)
  - `interface ChunkFloor { floorMs: number | null; minGapMs: number; bellReserveMs: number }`; `NO_FLOOR = { floorMs: null, minGapMs: 0, bellReserveMs: 0 }`; `STANDARD_FLOOR = { floorMs: 600_000, minGapMs: 5_000, bellReserveMs: 13_000 }`; constants `CHUNK_SESSION_FLOOR_MS = 600_000`, `MIN_CHUNK_GAP_MS = 5_000`, `CLOSING_BELL_MS = 8_000`, `CLOSING_BELL_RESERVE_MS = 13_000`, `MIN_FLOORED_CHUNKS = 2`; `flooredMeditation(...)`, `chunkedRecordedMs(...)` (signatures unchanged from `playback/chunkFloor.ts`)
  - `rowToMeditation`, `rowToChunk`, `rowToCourse`, `rowToTalk`, `rowToCourseSession`, `assembleCourseSessions`
- Consumes: nothing.

- [ ] **Step 1: Write failing tests** (alongside the ported ones):

```ts
// parse.test.ts
test('accepts the catalog name it is given', () => {
  expect(parseCatalog({ ...doc, catalog: 'demo' }, URL, { catalog: 'demo' }).meditations).toHaveLength(1);
});
test('refuses a different catalog name', () => {
  expect(() => parseCatalog({ ...doc, catalog: 'other' }, URL, { catalog: 'demo' })).toThrow('catalog: catalog must be demo');
});
test('resolves relative paths against a file:// catalog url', () => {
  const c = parseCatalog(doc, 'file:///data/catalog/catalog.json', { catalog: 'demo' });
  expect(c.chunks[0].audio_url).toBe('file:///data/catalog/audio/' + SHA + '.mp3');
});
// reader.test.ts
test('caches each catalog under its own key', async () => {
  const storage = memoryStorage();
  await createCatalogReader({ url: A, catalog: 'a', fetch: okFetch(docA), storage }).read();
  expect(await storage.getItem('meditation-catalog:v1:a')).not.toBeNull();
  expect(await storage.getItem('meditation-catalog:v1:b')).toBeNull();
});
// fixture.test.ts
test('parses the shared Meditation Studio fixture', () => {
  const c = parseCatalog(require('../fixtures/catalog.json'), 'https://example.com/catalog.json', { catalog: 'demo' });
  expect(c.meditations.length).toBeGreaterThan(0);
  expect(c.chunks.every(ch => ['intro', 'body', 'rescue', 'closing'].includes(ch.function))).toBe(true);
});
// floor.test.ts
test('STANDARD_FLOOR matches the Meditation Studio listed-duration rule', () => {
  expect(STANDARD_FLOOR).toEqual({ floorMs: 600_000, minGapMs: 5_000, bellReserveMs: 13_000 });
});
```

- [ ] **Step 2:** Run `npx jest --selectProjects meditation-catalog`; the new tests fail.
- [ ] **Step 3: Implement.** `types.ts`: keep only the domain types (drop Firestore collection refs and reads, `documentExists`); replace Firestore `Timestamp` with `TimestampLike` from `mappers.ts`. `parse.ts`: the catalog name comes from `options.catalog`; drop `STATIC_CATALOG_NAME`. `floor.ts`: move `playback/chunkFloor.ts` here (delete it from playback in Task 4) and add the two presets. Ported fixtures change chunk `function: 'opening'` to `'intro'`, URLs to `https://example.com/catalog.json`, and ids to the `demo-` prefix. `fixtures/catalog.json`: two meditations (one chunked, one whole), one course, one course session with a talk, ids `demo-…`, paths `audio/<64 hex>.mp3`, every column from Meditation Studio's `docs/FORMATS.md` present.
- [ ] **Step 4:** Validate the fixture with Meditation Studio: copy it into a temp catalog folder, then `uvx --from git+https://github.com/prokizzle/meditation-studio python -m meditation_studio.catalog check` with that folder (see Meditation Studio's README for the folder and prefix options). The asset files may be missing; record in the report exactly which checks passed. Fix the fixture until the schema, column and reference checks pass.
- [ ] **Step 5:** `package.json`: `main`/`module`/`types`/`exports` to `dist`, `"react-native": "src/index.ts"`, `files: ["dist", "src", "fixtures"]` (src required because the `react-native` field points into it), `sideEffects: false`, build `tsup src/index.ts --format esm,cjs --dts --sourcemap --clean`. Run `npx jest --selectProjects meditation-catalog` (all pass), `npm run build -w @prokizzle/meditation-catalog`, `npm run typecheck`.
- [ ] **Step 6: Commit:** `feat(catalog): standalone catalog reader for the Meditation Studio format`.

### Task 3: `@prokizzle/meditation-health`

**Files:**
- Create: `packages/meditation-health/{package.json,tsconfig.json,tsup.config.ts,app.plugin.js}`, `src/index.ts`, `plugin/withMeditationHealth.js`, `plugin/withMeditationHealth.test.ts`
- Move (git mv from playback): `healthPrompt.ts` (+ test) to `packages/meditation-health/src/`
- Modify: `plugin/withHealthConnectPermissions.js` (+ test)

**Interfaces:**
- Produces: `createHealthPrompt(deps: HealthPromptDeps): HealthPrompt` (renamed from `createHealthKitPrompt`, same behavior); `interface HealthPrompt { afterSessionFinished(session: { kind?: 'talk' } | null, window?: MindfulWindow | null): Promise<boolean>; request(): Promise<boolean> }`; `interface MindfulWindow { id: string; startMs: number; endMs: number }`; `interface KeyValueStorage { getItem(key: string): Promise<string | null>; setItem(key: string, value: string): Promise<void>; removeItem(key: string): Promise<void> }`; keys `HEALTH_PROMPT_KEY = 'meditation-health:requested'`, `HEALTH_PENDING_SESSIONS_KEY = 'meditation-health:pending-sessions'`. Config plugin `@prokizzle/meditation-health/app.plugin.js` with options `{ healthShareUsageDescription?: string; healthUpdateUsageDescription?: string }`.
- Consumes: nothing.

- [ ] **Step 1: Write failing tests:** `withMeditationHealth.test.ts`: `test('adds the HealthKit entitlement and usage strings once, even when applied twice')` asserting `com.apple.developer.healthkit === true`, `NSHealthUpdateUsageDescription` and `NSHealthShareUsageDescription` set to the defaults `'Logs your meditation time as Mindful Minutes.'` and `'Reads your Mindful Minutes so the app can show your practice.'`, and that the Android manifest gets the Health Connect declarations once (reuse `applyHealthConnectDeclarations`). `healthPrompt.test.ts`: the ported tests use the new key names.
- [ ] **Step 2:** Run `npx jest --selectProjects meditation-health`; the new tests fail.
- [ ] **Step 3: Implement** `withMeditationHealth(config, options)` composing `withEntitlementsPlist`, `withInfoPlist` and the existing Android declarations; `app.plugin.js` exports it. Add the Android permissions `android.permission.health.WRITE_MINDFULNESS` and `android.permission.health.READ_MINDFULNESS` if `becomingone/app.json` lists them (check it; record what you found).
- [ ] **Step 4:** Run tests (all pass), build, typecheck.
- [ ] **Step 5: Commit:** `feat(health): mindful-minutes prompt and config plugin`.

### Task 4: `@prokizzle/meditation-playback`

**Files:**
- Create: `packages/meditation-playback/{package.json,tsconfig.json,tsup.config.ts}`, `src/index.ts`, `src/deps.ts`, `src/deps.test.ts`, `src/purity.test.ts`
- Modify: `manager.ts`, `store.ts`, `selectors.ts`, `log.ts`, `artworkUrl.ts`, `resolveChunkSpecs.ts`, `sessionChunks.ts`, `sessionMetadata.ts`, `utils/migrateNowPlaying.ts` and their tests
- Delete: `chunkFloor.ts` (+ test; now in catalog), `appForeground.ts`, `healthPendingAuthority.ts` (+ tests; now adapters)

**Interfaces:**
- Consumes: `Chunk`, `Meditation`, `flooredMeditation`, `chunkedRecordedMs` from `@prokizzle/meditation-catalog`; `HealthPrompt`, `KeyValueStorage`, `createHealthPrompt` from `@prokizzle/meditation-health`.
- Produces (from `src/index.ts`):
  - `createPlaybackManager(deps: PlaybackManagerDeps): PlaybackManager` (replaces the `playbackManager` singleton; same methods)
  - `createPlaybackStore(storage: KeyValueStorage, options?: { key?: string }): PlaybackStore` (zustand + persist; default key `'meditation-playback'`, persist version stays 5)
  - `interface PlaybackManagerDeps { engine: AudioEngine; store: PlaybackStore; storage: KeyValueStorage; env: AppEnvironment; randomId(): string; reporter?: PlaybackReporter; now?(): number; health?: HealthPrompt }`
  - `interface AudioEngine`, `PlaybackReporter`, `AppEnvironment` exactly as in `kitmap/playback.md` §3.1, with `requestHealthKitAuthorization` renamed `requestHealthAuthorization`
  - `NowPlayingSnapshot.coverKind: CoverKind` becomes `coverKey: string | null` (an app-defined artwork key)
  - selectors, `closingBellFor`, `withClosingBell`, `sessionBell`, `spokenChunkCount`, `CLOSING_BELL_CHUNK_ID`, session-length helpers, utils, `nativeStateToPlaybackState`, `ChunkResolveError`, `resolveChunkSpecs`, `forgetPlayback(manager, store)`

- [ ] **Step 1: Write failing tests:**

```ts
// purity.test.ts — reads every non-test file under src/
test('imports nothing app-specific', () => {
  for (const src of sources()) {
    expect(src.text).not.toMatch(/from ['"](react-native|@sentry\/|expo-crypto|@react-native-async-storage|expo-router|firebase|@supabase)/);
  }
});
// deps.test.ts
test('works with no reporter', async () => {
  const m = createPlaybackManager({ ...fakeDeps(), reporter: undefined });
  await expect(m.load(args)).resolves.not.toThrow();
});
test('starts empty when persisted state is corrupt', async () => {
  const storage = memoryStorage({ 'meditation-playback': '{not json' });
  const store = createPlaybackStore(storage);
  await waitForHydration(store);
  expect(store.getState().nowPlaying).toBeNull();
});
test('uses the default storage key', async () => {
  const storage = memoryStorage();
  const store = createPlaybackStore(storage);
  store.getState().setNowPlaying(snapshot);
  await flush();
  expect(await storage.getItem('meditation-playback')).not.toBeNull();
});
```

- [ ] **Step 2:** Run `npx jest --selectProjects meditation-playback`; the new tests fail.
- [ ] **Step 3: Implement.** Turn the module singleton into the factory. Every `Sentry.captureException` goes to `deps.reporter?.captureException`; `log.ts` takes the reporter for breadcrumbs and logs to console only when `__DEV__`. `randomUUID` becomes `deps.randomId`; `Date.now` becomes `deps.now ?? Date.now`; `appForeground` and `nativeKeepsPendingSession` come from `deps.env`. The HealthKit prompt is `deps.health` (the manager no longer builds it). `artworkUrl.ts` takes a `resolve(url) => Promise<string>` and drops `parseCatalogAudioRef`. Migrators map an old `coverKind` to `coverKey: null`. Port the 8 `manager.*.test.ts` files to a fake engine built from the `AudioEngine` interface instead of `jest.mock('@feelingmindful/meditation-audio')`.
- [ ] **Step 4:** Run tests (all pass), build, typecheck, `npm run lint`.
- [ ] **Step 5: Commit:** `feat(playback): headless session manager with injected services`.

### Task 5: `@prokizzle/expo-meditation-audio`

**Files:**
- Modify: `packages/expo-meditation-audio/{package.json,tsconfig.json,Project.swift}`, `ios/*.swift`, `ios/MeditationAudio.podspec`, `android/build.gradle`, `android/src/**`, `Tests/*.swift`, `src/index.ts`, `src/types.ts`
- Create: `app.plugin.js`, `plugin/withMeditationAudio.js`, `plugin/withMeditationAudio.test.ts`, `packages/meditation-playback/src/engine.contract.test.ts`

**Interfaces:**
- Consumes: `AudioEngine` from `@prokizzle/meditation-playback` (dev dependency, for the contract test).
- Produces: `MeditationAudio` with `requestHealthKitAuthorization` renamed `requestHealthAuthorization` (JS and native `AsyncFunction` name); module names stay `MeditationAudio` / `expo.modules.meditationaudio.MeditationAudioModule`; config plugin adds `UIBackgroundModes: ['audio']`.

- [ ] **Step 1: Write failing tests:** `withMeditationAudio.test.ts`: `test('adds the audio background mode once, even when applied twice')`. `engine.contract.test.ts`: `const engine: AudioEngine = MeditationAudio;` plus `test('MeditationAudio satisfies AudioEngine', () => expect(typeof engine.prepare).toBe('function'))` (the type check is the real test; it runs under `npm run typecheck`).
- [ ] **Step 2:** Run them; they fail.
- [ ] **Step 3: Implement.** Replace `internal/module_scripts` with `expo-module-scripts` (scripts `build`, `clean`, `test`, `prepare`). Rename: Keychain service and Android KeyStore alias `com.feelingmindful.audiocache` → `expo.modules.meditationaudio.cache`; logger subsystem → `expo.modules.meditationaudio`; Tuist bundle ids → `dev.prokizzle.meditationaudio.kit` and `.kit.tests`; header comments `// FeelingMindful` removed; test fixture URLs `example-content` → `example-content`; author stays `Nick Prokesch`. `package.json` name, `license`, `repository` (`prokizzle/expo-meditation-kit`, `directory`), peer ranges, `files` (`build`, `ios`, `android`, `app.plugin.js`, `plugin`, `expo-module.config.json`, `*.podspec`; not `Tests`).
- [ ] **Step 4:** Run the JS tests and typecheck; run Swift tests: `cd packages/expo-meditation-audio && tuist generate --no-open && tuist test --no-selective-testing` (expect the 16 test files to pass). Kotlin tests run in Task 7.
- [ ] **Step 5: Commit:** `feat(audio): publishable native audio module with neutral identifiers`.

### Task 6: `@prokizzle/expo-meditation-player`

**Files:**
- Modify: everything in `packages/expo-meditation-player` that says `MeditationPopup`/`meditationpopup`/`meditation-popup`: `expo-module.config.json`, `ios/MeditationPopupModule.swift` → `ios/MeditationPlayerModule.swift`, `ios/MeditationPopup.podspec` → `ios/MeditationPlayer.podspec`, `android/src/main/java/expo/modules/meditationpopup/` → `.../meditationplayer/`, `android/build.gradle`, `Project.swift`, `Tests/`, `src/index.ts`, `src/types.ts`, `package.json`

**Interfaces:**
- Produces: `MeditationPlayer = { mount(props: PlayerMountProps), dismiss(), open(), close(), setProgress(fraction: number), addStateListener(cb: PlayerStateHandler): Subscription }`; types `PlayerMountProps`, `PlayerState = 'hidden' | 'closed' | 'open'`, `PlayerStateHandler`, `Subscription`; native module name `MeditationPlayer`; Android namespace `expo.modules.meditationplayer`; iOS deployment target 17.0 in both podspec and `Project.swift`.

- [ ] **Step 1: Write failing test** `src/index.test.ts`: mock `requireNativeModule` and assert it is called with `'MeditationPlayer'`, and that `MeditationPlayer` exposes the six functions.
- [ ] **Step 2:** Run it; it fails.
- [ ] **Step 3: Implement** the rename across Swift `Name("MeditationPlayer")`, Kotlin `Name("MeditationPlayer")`, config, Tuist bundle ids `dev.prokizzle.meditationplayer.kit(.tests)`, logger subsystem `expo.modules.meditationplayer`; same `package.json` treatment as Task 5. `git grep -i popup -- packages/expo-meditation-player` may still match `LNPopupController` and the iOS popup API it wraps; nothing else.
- [ ] **Step 4:** Run the JS test, typecheck, and `tuist generate --no-open && tuist test --no-selective-testing` in the package.
- [ ] **Step 5: Commit:** `feat(player): publishable native mini-player and full player`.

### Task 7: Example app and native CI checks

**Files:**
- Create: `apps/example/` (Expo SDK 58 `blank-typescript`, committed without `ios/` and `android/`), `apps/example/app/index.tsx`, `apps/example/src/wiring.ts`, `apps/example/assets/catalog/` (copy of `packages/meditation-catalog/fixtures/catalog.json` plus generated tone files named by sha256), `scripts/gen-tones.mjs`

**Interfaces:**
- Consumes: all five packages (workspace `"*"` deps).
- Produces: an app that lists the fixture catalog, plays a meditation through `createPlaybackManager` + `MeditationAudio`, and shows `MeditationPlayer` as mini and full player. `npm run android:unit` and `npm run ios:build` scripts at the root.

- [ ] **Step 1:** Generate the app; add `expo-build-properties` with Android `minSdkVersion: 26` and iOS `deploymentTarget: '17.0'`; add both config plugins to `app.json`. App identifiers `dev.prokizzle.meditationkit.example`.
- [ ] **Step 2:** `scripts/gen-tones.mjs` writes a few seconds of sine tones as mp3 (with ffmpeg) into the asset catalog and rewrites the fixture's `audio_url`s to their sha256 names. No voice or third-party audio.
- [ ] **Step 3:** `wiring.ts` builds the reader (asset base URL), content (`STANDARD_FLOOR`), store and manager (AsyncStorage adapter, `expo-crypto` for `randomId`, AppState adapter, no reporter).
- [ ] **Step 4: Verify Android:** `cd apps/example && npx expo prebuild -p android --no-install --clean && cd android && ./gradlew projects` to find the module project names, then run `testDebugUnitTest` for both modules; all 10 Kotlin test files pass. Record the exact command as root script `android:unit`.
- [ ] **Step 5: Verify iOS build:** `npx expo prebuild -p ios --clean`, `pod install`, `xcodebuild ... -sdk iphonesimulator build` succeeds. Record as root script `ios:build`.
- [ ] **Step 6:** Manual check, noted in the report: run the app in the iOS simulator, play one meditation to the end, see the mini player and the lock-screen metadata.
- [ ] **Step 7: Commit:** `feat(example): example app that proves the native modules`.

### Task 8: Release setup, CI, docs and brand gate

**Files:**
- Create: `.changeset/config.json`, `.github/workflows/ci.yml`, `.github/workflows/release.yml`, `scripts/check-brand.mjs`, `scripts/check-brand.test.mjs`, `packages/*/README.md`, `CONTRIBUTING.md`
- Modify: `README.md`

**Interfaces:**
- Produces: `npm run check:brand` (exit 1 on any forbidden name from Global Constraints, listing file:line); CI jobs `js`, `ios`, `android`.

- [ ] **Step 1: Write failing test** `scripts/check-brand.test.mjs`: a temp file containing `com.feelingmindful.x` makes `checkBrand(dir)` return one hit; a clean temp dir returns none; the word list includes every term in Global Constraints, IFS terms matched as whole words (so `createPlaybackManager` and `parts` in ordinary code never match).
- [ ] **Step 2:** Run with `node --test scripts/`; it fails.
- [ ] **Step 3: Implement** `check-brand.mjs`, then run it on the repo and fix every hit.
- [ ] **Step 4:** `ci.yml`: `js` (ubuntu: `npm ci --legacy-peer-deps`, typecheck, lint, `npm test -- --coverage`, `npm run build`, `npm run check:brand`, `npm pack --dry-run --workspaces`); `ios` (macos-latest: tuist tests for both native packages, then `npm run ios:build`); `android` (ubuntu, Java 17: `npm run android:unit`, Gradle cache). Actions pinned by commit SHA. `release.yml`: changesets action that only opens the version PR (`publish` unset). `.changeset/config.json`: `access: public`, base branch `main`.
- [ ] **Step 5: Docs.** Each package README: what it does, install (`npx expo install @prokizzle/<name>`), the config plugin line where there is one, a minimal usage example matching the exported signatures, license. Root README: the five packages, how they fit together, the link to Meditation Studio as the catalog writer, development commands, AGPL note.
- [ ] **Step 6: Verify:** all of Step 4's `js` commands pass locally; `gitleaks git . --redact` finds nothing; `git grep -il "feelingmindful\|becomingone\|example"` returns nothing outside `docs/superpowers/` (which records the history decisions) and that folder has none of `Example`.
- [ ] **Step 7: Commit:** `ci: release setup, CI, docs and brand gate`. Fast-forward local `main` to `build` only if the controller says so; never push.

### Task 9: Hand-off (each step needs Nick's yes)

- [ ] Ask Nick: create public `prokizzle/expo-meditation-kit` and push `main`.
- [ ] Ask Nick to log in to npm as `prokizzle` (`! npm login`, account email nick@prokes.ch), then run `npx changeset publish` for the five `0.1.0` packages and check each on the registry.
- [ ] Note for the template plan: `becomingone` is renamed and stripped there, including removing `tools/meditation-pipeline`.
