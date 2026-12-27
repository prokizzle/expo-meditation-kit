# Expo meditation kit, app template, and the @prokizzle npm scope

Date: 2026-12-27. Status: approved in conversation ("yeah"), builder check pending.

## Intent and the why

BecomingOne was an IFS-themed meditation app. The apps are shut down. Nick wants the
reusable engineering in it to outlive the product, as an open-source portfolio piece and
as the starting point for their next meditation app:

- the native audio engine and native player become installable Expo libraries anyone can use;
- the app itself becomes a plain, themeable template for meditation apps, with no IFS
  content and no BecomingOne branding;
- every npm package Nick publishes lives under one scope they own, `@prokizzle`, and the
  company scopes (`@feelingmindful`, `@playaos`) are retired.

The template pairs with Meditation Studio (`prokizzle/meditation-studio`): Studio writes a
catalog folder (`catalog.json` + audio), the template plays it.

## Goals

1. **Library repo `prokizzle/expo-meditation-kit`** (public, AGPL-3.0, history carried over
   from `becomingone` with `git filter-repo`), publishing five packages:
   - `@prokizzle/expo-meditation-audio`: native module (iOS + Android) from
     `packages/meditation-audio`: chunked session playback stretched to a target length,
     ambient bed, lock-screen metadata.
   - `@prokizzle/expo-meditation-player`: native mini-player bar + full player hosting RN
     views, from `packages/meditation-popup` (renamed: "popup" undersells it).
   - `@prokizzle/meditation-playback`: the session manager over the audio module, from
     `src/playback` (manager, chunk URLs, closing bell, recover/retarget, mini-player state).
   - `@prokizzle/meditation-catalog`: catalog client for the Meditation Studio format
     (`schema` 1), from `src/catalog`.
   - `@prokizzle/meditation-health`: the JS side of mindful-minutes logging (health prompt,
     pending-authority logic) plus the `withHealthConnectPermissions` config plugin. The
     native HealthKit / Health Connect writers stay in `expo-meditation-audio`.
2. **Template repo**: `becomingone` renamed `prokizzle/meditation-app-template`, marked a
   GitHub template, usable with `npx create-expo-app --template`. Screens: library, course,
   player, practice history, settings. One config file (`meditation.config.ts`) holds app
   name, bundle ID, colors, fonts, icons, catalog URL. Depends on the published libraries,
   not on local `packages/`.
3. **SAT** (`a private app repo`, private) is out of scope here. It keeps its
   `vendor/becomingone` submodule, pinned to a commit from before the template work. Moving
   it to the published packages, plus copying the Firebase, account, progression, player
   and theme code it uses (about 35 modules) into its own repo, is tracked as a SAT GitHub
   issue. No urgency: SAT is not live.
4. **npm consolidation**: the 12 published packages move to `@prokizzle`:
   `@feelingmindful/{thinking-graph,knowledge-graph,fireplexity-mcp,ynab-mcp-server}`,
   `@playaos/{api-client,cli,embed-sdk,mcp,react,ui,ui-default,ui-kit}`.

## Non-goals

- No sign-in, accounts, subscriptions or paywall in the template.
- No Firebase or Supabase in the libraries or the template (the catalog is a static folder
  over HTTPS).
- No new playback features; extraction keeps behavior and its tests.
- Not rewriting history of the already-public `becomingone` beyond the rename; IFS content
  is removed going forward (it is Nick's own and already public).

## Anti-goals

- Libraries that only work inside one app: anything app-specific (error reporting,
  storage, URL signing, theme) is injected, never imported.
- Any `feelingmindful`, `com.feelingmindful.*`, BecomingOne or IFS name left in the
  template or the libraries.
- Breaking existing users of the 12 packages: old names keep working, deprecated with a
  pointer to the new name; nothing is unpublished.

## Constraints

- Licenses, copyright Nick Prokesch:
  - the new kit packages and the template: AGPL-3.0 (Nick: "AGPL seems good in the AI age,
    so agents can submit PRs and increase open-source engagement");
  - moved packages: Nick's own originals become AGPL-3.0 from their first `@prokizzle`
    release; forks keep their upstream license and notice; SDKs that other apps embed stay
    MIT (Claude's call, see below).
- npm scope `@prokizzle` is owned by Nick's npm user `prokizzle` (account email
  nick@prokes.ch). Publishing, deprecating and any org change are done only after Nick
  logs in themselves (`npm login`) and says yes.
- Expo SDK and React Native versions stay at what `becomingone` builds with today.
- Native modules keep their Swift tests (`Tests/`, `Project.swift`) and Android code.
- GitHub repo creation, renames, template flag, npm publish and PRs on SAT each need
  Nick's yes at the moment they happen.

## Approaches

1. **One library repo, five packages (chosen).** One CI, one release flow (changesets),
   shared tooling; history kept. Cost: package boundaries are enforced by lint, not by
   repos.
2. Five repos, one per package. Clean boundaries, but five CIs and release flows for a
   solo maintainer.
3. Keep the libraries inside the template as local packages. Least work, but nothing is
   installable, and SAT keeps a submodule.

Nick picked 1 ("yeah"), with npm under `@prokizzle`.

## Decided shape

**Order** (each step leaves everything building):
1. `expo-meditation-kit` cut from `becomingone` history: `packages/meditation-audio`,
   `packages/meditation-popup`, `src/playback`, `src/catalog`, the health pieces, their tests.
2. Decouple: playback takes adapters
   `{ resolveAudioUrl, storage, reportError, log }`; catalog takes `{ baseUrl, fetch,
   storage }`; Firebase, Supabase, Sentry, zustand-store and theme imports are removed.
   Catalog client reads Meditation Studio's `catalog.json` (schema 1) and nothing else.
3. Packages build with `expo-module-scripts` (native) and `tsup` (JS); changesets for
   versions; CI runs jest, Swift tests, Android unit tests.
4. Template: strip IFS (parts tab, dialogue, reflection copy, IFS theme tokens/icons,
   `fastlane/metadata/GoodParts`, BecomingOne branding, `com.feelingmindful.*`), remove
   Firebase/Supabase, wire the libraries, add `meditation.config.ts` and a
   sample catalog (a few seconds of generated tones, no voice content).
5. (SAT migration: tracked in the SAT issue, not in this plan.)
6. npm consolidation, per package: publish `@prokizzle/<name>` at the same version from
   its repo, update every consumer (Nick's Claude Code MCP config for thinking-graph and
   knowledge-graph, READMEs, dependent repos), then `npm deprecate` the old name with
   "moved to @prokizzle/<name>". Org removal is checked against npm's rules once logged in.

## Left to the builder

- Exact adapter type names and file layout inside each package.
- Which BecomingOne screens are generic enough to keep vs. rebuild plainly.
- Sample catalog content and template default theme (neutral, not IFS).
- Whether `meditation-health` stays separate or folds into playback if it turns out tiny.

## Builder check: settled calls (Claude's calls, for Nick to check)

Verified against the code on 2026-12-27; corrections to the first draft are folded in here.

- **Catalog contract.** `meditation-catalog` takes today's schema 1 shape (the tables and
  columns in Meditation Studio's `docs/FORMATS.md`, which match `src/supabase/mappers.ts`).
  The catalog name (hardcoded `'example'` today) and the session policy numbers (chunk floor,
  gap, bell reserve, keyed on the catalog name today) become client options. One shared
  fixture `catalog.json` is tested in both this repo and Meditation Studio. The catalog
  package owns the domain types (Meditation, Chunk, Course, CourseSession, Talk);
  `meditation-playback` depends on it.
- **Playback is headless.** Manager, store, selectors, chunk and bell logic. `PlayerRoute`
  and `MiniPlayerHost` stay in the app. Persisted state no longer carries IFS cover kinds.
- **Branded names go.** Storage keys (`bo-playback-store`, `bo-healthkit-*`), Keychain and
  Keystore aliases, logger subsystems and Tuist bundle IDs move to neutral names. No app is
  live, so no user data migration is needed.
- **Config plugins.** `expo-meditation-audio` ships an `app.plugin.js` that adds background
  audio; `meditation-health` ships the HealthKit entitlement, usage strings and Health
  Connect permissions.
- **Native module names** become `MeditationPlayer` in the first release.
- **Tests move with the code**: the jest setup (unit + jest-expo projects) and mocks are
  rewritten against the adapters. CI adds a macOS job (`tuist generate`, `xcodebuild test`)
  and a Gradle unit-test job. Neither runs in `becomingone` today.
- **Versions.** All five start at 0.1.0. Peer ranges around Expo ~58.0.19, React Native
  0.88.0, React 19.3.0.
- **Releases.** Changesets bumps versions and opens a release PR in CI; `changeset publish`
  runs locally after Nick logs in. No npm token in GitHub.
- **Before publishing**, the template points at the local kit with `file:` deps on a branch
  that is never merged to main.
- **Template scope.** Onboarding is removed. Practice history keeps the on-device log
  (`deviceLog`). The old `tools/meditation-pipeline` is removed (Meditation Studio
  replaces it). Sample catalog: generated tones bundled as an asset; the client accepts a
  file or asset base URL as well as HTTPS. A closing bell is bundled with its source noted.
- **Logins.** The 12 existing packages are maintained by npm user `prokizzle3`; the
  `@prokizzle` scope belongs to user `prokizzle`. Publish runs as `prokizzle`, deprecate as
  `prokizzle3` (or add `prokizzle` as a maintainer first).
- **No clash with Meditation Studio**: each extraction runs from its own fresh clone.

## Open questions for Nick

Answered 2026-12-27:
1. SAT moving off the submodule: yes, later, as a SAT GitHub issue (SAT is not live).
2. PlayaOS is Nick's alone, with no known outside developers: all 8 `@playaos` packages move.
3. Licenses: AGPL by default, MIT where it makes sense.
4. `ynab-mcp-server` (fork of Caleb LeNoir's MIT project): republished as
   `@prokizzle/ynab-mcp-server`, MIT, his copyright notice kept.
5. The native player is published in the kit as `@prokizzle/expo-meditation-player`, and
   the template uses it for its mini-player and full player, so it is proven before release.

Claude's calls on licenses, for Nick to check (each moved package keeps its version line;
the license changes only from the first `@prokizzle` release):
- AGPL-3.0: `thinking-graph` (Nick's own), `fireplexity-mcp` if it is Nick's own,
  `@playaos/cli`, `@playaos/mcp`.
- MIT, upstream notice kept: `knowledge-graph` (fork), `ynab-mcp-server` (fork).
- MIT, embedded in other apps: `@playaos/api-client`, `embed-sdk`, `react`, `ui`,
  `ui-default`, `ui-kit`.
