# @prokizzle/expo-meditation-player

## 0.1.2

### Patch Changes

- fb984f2: Remove internal ticket references from native source comments.

## 0.1.1

### Patch Changes

- Fix the Android bar docking: the collapsed sheet no longer shows the top of the full player below the bar, the bar pads for the navigation bar even when it mounts before the window insets arrive, and only the drawn bar takes touches. Add a `bottomOffset` mount option and `MeditationPlayer.setBottomOffset(dp)` (Android only) so the bar can dock above an app's own bottom tab bar instead of covering it.
- Mark the `expo-modules-core` peer optional. `expo` provides it, so expo-doctor no longer reports a missing peer dependency.
