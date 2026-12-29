# @prokizzle/meditation-playback

Headless playback manager and persisted state for Expo meditation apps. It owns the audio engine's lifecycle, so audio survives navigation. Every app service (storage, error reporting, app lifecycle, ids) is injected, so the library imports no backend SDK.

## Install

```sh
npx expo install @prokizzle/meditation-playback zustand reselect
```

No config plugin. Requires React 19.3.0. Pair it with `@prokizzle/expo-meditation-audio`, whose module satisfies the `AudioEngine` interface as is.

## Usage

```ts
import { MeditationAudio } from '@prokizzle/expo-meditation-audio';
import { createPlaybackManager, createPlaybackStore } from '@prokizzle/meditation-playback';

const storage = {
  getItem: (key: string) => myStorage.getItem(key),
  setItem: (key: string, value: string) => myStorage.setItem(key, value),
  removeItem: (key: string) => myStorage.removeItem(key),
};

const manager = createPlaybackManager({
  engine: MeditationAudio,
  store: createPlaybackStore(storage),
  storage,
  env: {
    isActive: () => AppState.currentState === 'active',
    onceActive: (cb) => {
      const sub = AppState.addEventListener('change', (s) => {
        if (s === 'active') {
          sub.remove();
          cb();
        }
      });
    },
    nativeKeepsPendingSession: () => Platform.OS === 'ios',
  },
  randomId: () => crypto.randomUUID(),
  // reporter: optional { captureException, breadcrumb }; omitted, errors go nowhere.
});

await manager.loadSession({ lessonId, snapshot, chunks, targetDurationMs, metadata, autoplay: true });
```

Before you start a session, `shouldConfirmReplace(store.getState(), nextLessonId)` tells you whether to ask first. It is true only when a different session is loading, ready, playing or paused, since the engine plays one session at a time.

## Session length

`sessionLengthOptions(recordedMinutes, standardMinutes, labels)` builds a length picker: the recording as it is first, then each of your standard lengths that is longer than the recording. Pass `durationSeconds / 60`, so a 12 min 20 s recording is not offered 10 minutes. The wording is yours:

```ts
const STANDARD_MINUTES = [10, 15, 20, 30];
const options = sessionLengthOptions(meditation.duration / 60, STANDARD_MINUTES, {
  asRecorded: (m) => `As recorded · ${m} min`,
  option: (m) => `${m} min`,
  optionSpoken: (m) => `${m} minute session`, // optional; defaults to the visible label
});
```

`stepSessionDefault(current, direction, standardMinutes)` moves a default length one step through as recorded (`null`) and the standard lengths, and holds at either end.

## Listener preferences

`createSessionLengthPreference(storage, { key, minutes })` and `createClosingBellPreference(storage, { key, defaultOn })` keep the default session length and the closing-bell switch on the device. Each `load(id)` and `save(id, value)` uses the key `<key>:<id>`, so pass a device-local id or an account id. Keys default to `meditation-playback:session-length:v1` and `meditation-playback:closing-bell:v1`; set your own to namespace them. An unreadable value loads as the default (as recorded, and bell on), and a failed save rejects.

```ts
const lengths = createSessionLengthPreference(storage, { key: 'my-app:session-length', minutes: STANDARD_MINUTES });
const bell = createClosingBellPreference(storage, { key: 'my-app:closing-bell' });

const minutes = initialSessionMinutes(await lengths.load(deviceId), meditation.duration / 60);

const findBell = () =>
  findClosingBell({
    id: deviceId,
    isOn: (id) => bell.load(id),
    localUri: async () => (await Asset.fromModule(require('./assets/bell.mp3')).downloadAsync()).localUri,
    durationMs: 8000, // your sound's length; defaults to CLOSING_BELL_MS
  });
const closingBell = await closingBellFor(kind, findBell);
```

`initialSessionMinutes` falls back to as recorded (`null`) when the recording already reaches the stored length. `findClosingBell` loads the sound only when the switch is on, and returns `null` when it will not load.

Check the exported `KeyValueStorage` and `PlaybackManagerDeps` types for the exact shapes.

## License

AGPL-3.0-only. Copyright Nick Prokesch.
