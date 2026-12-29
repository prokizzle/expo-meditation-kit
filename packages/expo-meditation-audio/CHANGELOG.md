# @prokizzle/expo-meditation-audio

## 0.2.1

### Patch Changes

- fb984f2: Remove internal ticket references from native source comments.

## 0.2.0

### Minor Changes

- 0cd18cb: iOS: a cached chunk that no longer decrypts (truncated, corrupt, or written under another key) is now deleted and downloaded again on the next load, as Android already does. Before, such an entry failed every later load. A chunk that is unreadable only because the phone is locked keeps its existing handling.

## 0.1.1

### Patch Changes

- Fix an Android crash (`ForegroundServiceDidNotStartInTimeException`) when a session ended, stayed paused, or was stopped before Media3 had promoted the playback service to the foreground. The service now adds its media session at once and promotes itself with a placeholder notification on every engine start, which the media notification then replaces. A stop that arrives before that promotion is deferred until it has happened, and a foreground start that Android refuses from the background no longer crashes the app.
- Mark the `expo-modules-core` peer optional. `expo` provides it, so expo-doctor no longer reports a missing peer dependency.
