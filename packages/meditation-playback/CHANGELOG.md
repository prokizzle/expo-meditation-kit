# @prokizzle/meditation-playback

## 0.2.0

### Minor Changes

- 6a952c3: Add `createCatalogAudioSigner(signBatch, now)` for `storage://<bucket>/<key>` audio and covers. It signs in one call per bucket through the `SignBatch` you inject, caches each URL for 6 hours and reuses it while more than an hour is left. It exposes `signAll`, `signOne` and `forget`, which fit the `resolve` and `forget` seams of `resolveChunkSpecs`. Also add `parseCatalogAudioRef` and `canResignAudio`, which tells whether a session's `resign` applies.
- ccfa6f9: Add `createSessionLengthPreference` and `createClosingBellPreference` to keep the default session length and the closing-bell switch on the device, per id and under a key you choose. Also add `parseStoredSessionMinutes`, `initialSessionMinutes`, `parseStoredClosingBell` and `findClosingBell`, which builds the bell `closingBellFor` plays.
- 86738d5: Bump `PLAYBACK_STORE_VERSION` from 5 to 6. A version 5 slot written before the `coverKind` to `coverKey` rename now runs through `migratePlaybackState`, so its snapshot rehydrates with `coverKey: null` instead of a missing `coverKey` and a stale `coverKind`.
- e7027a3: Add `sessionLengthOptions(recordedMinutes, standardMinutes, labels)` and `stepSessionDefault(current, direction, standardMinutes)` for a session-length picker. The app passes its standard lengths and its wording.
- 46b0c2b: Add `shouldConfirmReplace(state, nextId)`. It returns true only when a different session is loading, ready, playing or paused, so an app can ask before starting `nextId` stops audio in progress. Reopening the session in progress, or starting one with nothing in progress, needs no confirmation.

### Patch Changes

- Updated dependencies [13d9fe2]
- Updated dependencies [9b6023c]
  - @prokizzle/meditation-catalog@0.2.0
  - @prokizzle/meditation-health@0.2.0
