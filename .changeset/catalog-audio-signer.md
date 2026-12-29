---
"@prokizzle/meditation-playback": minor
---

Add `createCatalogAudioSigner(signBatch, now)` for `storage://<bucket>/<key>` audio and covers. It signs in one call per bucket through the `SignBatch` you inject, caches each URL for 6 hours and reuses it while more than an hour is left. It exposes `signAll`, `signOne` and `forget`, which fit the `resolve` and `forget` seams of `resolveChunkSpecs`. Also add `parseCatalogAudioRef` and `canResignAudio`, which tells whether a session's `resign` applies.
