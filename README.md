# expo-meditation-kit

Audio, player, playback, catalog and health building blocks for Expo meditation apps.

| Package | Kind | Purpose |
|---|---|---|
| `@prokizzle/expo-meditation-audio` | native Expo module | Gapless chunked audio engine |
| `@prokizzle/expo-meditation-player` | native Expo module | Now-playing and lock-screen player surface |
| `@prokizzle/meditation-playback` | TypeScript | Playback manager and state |
| `@prokizzle/meditation-catalog` | TypeScript | Catalog types, readers and mappers |
| `@prokizzle/meditation-health` | TypeScript | Health Connect config plugin |

App services (storage, error reporting, URL signing, app lifecycle) are injected, so the libraries import no backend SDKs.

```sh
npm install
npm test
npm run typecheck
```

## License

AGPL-3.0-only. Copyright Nick Prokesch.
