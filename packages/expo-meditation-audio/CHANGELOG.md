# @prokizzle/expo-meditation-audio

## 0.1.1

### Patch Changes

- Fix an Android crash (`ForegroundServiceDidNotStartInTimeException`) when a session ended, stayed paused, or was stopped before Media3 had promoted the playback service to the foreground. The service now adds its media session at once and promotes itself with a placeholder notification on every engine start, which the media notification then replaces. A stop that arrives before that promotion is deferred until it has happened, and a foreground start that Android refuses from the background no longer crashes the app.
- Mark the `expo-modules-core` peer optional. `expo` provides it, so expo-doctor no longer reports a missing peer dependency.
