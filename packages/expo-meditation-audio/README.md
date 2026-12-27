# @prokizzle/expo-meditation-audio

Native Expo module (iOS and Android) that plays a meditation as a chunked session stretched to a target length, with an encrypted audio cache, an ambient bed, lock-screen metadata and mindful-minutes writes (HealthKit, Health Connect).

## Install

```sh
npx expo install @prokizzle/expo-meditation-audio
```

Add the config plugin to `app.json`. It adds the `audio` background mode on iOS so a session keeps playing with the screen locked. Applying it twice changes nothing.

```json
{ "expo": { "plugins": ["@prokizzle/expo-meditation-audio"] } }
```

Requires Expo SDK 58 (^58.1.5), React Native ~0.88.2 and React ~19.3.0. It is a native module, so it needs a development build, not Expo Go.

## Usage

```ts
import { MeditationAudio } from '@prokizzle/expo-meditation-audio';

await MeditationAudio.prepare(
  [{ id: 'intro', url: 'https://example.com/audio/intro.mp3', durationMs: 60_000, function: 'intro' }],
  10 * 60_000, // target length of the whole session, in ms
  { title: 'Morning sit', artist: 'Example' },
);
const progress = MeditationAudio.addProgressListener(({ fraction }) => console.log(fraction));
await MeditationAudio.play();
// later
progress.remove();
await MeditationAudio.stop();
```

`@prokizzle/meditation-playback` drives this module for you and is the usual way to use it.

## License

AGPL-3.0-only. Copyright Nick Prokesch.
