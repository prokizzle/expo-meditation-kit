# expo-meditation-kit

Audio, player, playback, catalog and health building blocks for Expo meditation apps. Five npm packages in one workspace.

| Package | Kind | Purpose |
|---|---|---|
| [`@prokizzle/expo-meditation-audio`](packages/expo-meditation-audio) | native Expo module | Chunked session playback stretched to a target length, ambient bed, lock-screen metadata, mindful-minutes writes |
| [`@prokizzle/expo-meditation-player`](packages/expo-meditation-player) | native Expo module | Docked mini-player bar and expandable full player |
| [`@prokizzle/meditation-playback`](packages/meditation-playback) | TypeScript | Playback manager and persisted state over an injected audio engine |
| [`@prokizzle/meditation-catalog`](packages/meditation-catalog) | TypeScript | Catalog types, reader and mappers |
| [`@prokizzle/meditation-health`](packages/meditation-health) | TypeScript + config plugin | Mindful-minutes prompt, HealthKit and Health Connect config |

Targets Expo SDK 58 (^58.1.5), React Native ~0.88.2 and React ~19.3.0.

## How the packages fit together

```
catalog.json + audio/  --(meditation-catalog)-->  meditations, chunks, courses
                                                        |
                              chunk URLs + session length
                                                        v
 app services --(injected)--> meditation-playback --> expo-meditation-audio (native engine)
 (storage, reporter,                |   \
  app lifecycle, ids)               |    +--> meditation-health (mindful-minutes prompt)
                                    v
                         expo-meditation-player (mini-player and full player UI)
```

- `meditation-catalog` turns a catalog document into typed content.
- `meditation-playback` plays that content through an `AudioEngine`. `expo-meditation-audio` satisfies the interface as is.
- `meditation-health` asks for mindful-minutes access once, after a meditation, and its config plugin declares the permissions.
- `expo-meditation-player` docks the player UI. It is independent of the rest.

The libraries import no Firebase, Supabase, Sentry, router, theme or storage SDK. The app passes those in.

## The catalog format

The catalog is a static folder: a `catalog.json` plus an `audio/` directory. [Meditation Studio](https://github.com/prokizzle/meditation-studio) writes it; `meditation-catalog` reads it. Host the folder anywhere that serves it over HTTPS, or bundle it and use a `file:` URL.

## Development

```sh
npm ci --legacy-peer-deps
npm test               # Jest, all packages
npm run typecheck
npm run lint
npm run build
npm run check:brand    # fails on names that must not appear in the tree
npm run check:licenses # fails on a dependency license outside the allowlist
npm run test:scripts   # tests for the scripts in scripts/
npm run android:unit   # Kotlin unit tests, via the example app
npm run ios:build      # builds the example app for the iOS simulator
```

Swift tests run per native package: `cd packages/expo-meditation-audio && tuist generate --no-open && tuist test --no-selective-testing`. See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

AGPL-3.0-only. Copyright Nick Prokesch. The AGPL covers network use: if you run a modified version as a service, you must offer its source to the people who use it. See [LICENSE](LICENSE).
