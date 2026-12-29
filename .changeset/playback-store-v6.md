---
"@prokizzle/meditation-playback": minor
---

Bump `PLAYBACK_STORE_VERSION` from 5 to 6. A version 5 slot written before the `coverKind` to `coverKey` rename now runs through `migratePlaybackState`, so its snapshot rehydrates with `coverKey: null` instead of a missing `coverKey` and a stale `coverKind`.
