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
  asRecorded: (m) => `Recording, ${m}m`,
  option: (m) => `${m}m`,
  optionSpoken: (m) => `${m} minutes`, // optional; defaults to the visible label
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

## Signed audio from a private bucket

A catalog can name audio and covers as `storage://<bucket>/<object key>`. `createCatalogAudioSigner(signBatch)` signs them through a `SignBatch` you write for your storage host. It makes one call per bucket, signs for 6 hours, and reuses a URL while more than an hour is left, so the native players' URL-keyed caches keep hitting.

```ts
const signer = createCatalogAudioSigner(signBatch);

const resolveDeps = {
  // Plain https audio passes through; only storage refs are signed.
  resolve: (v: string) => (parseCatalogAudioRef(v) ? signer.signOne(v) : Promise.resolve(v)),
  forget: signer.forget,
  report: (err: unknown, chunk: Chunk) => reporter.captureException(err, { tags: { chunk: chunk.id } }),
  reportMissing: () => {},
};
const audio = chunks.map((c) => c.audioUrl);
// Chunks resolve in parallel, so sign every ref first: one call per bucket, then each chunk reads
// the cache. A failed batch is not fatal; resolveChunkSpecs signs any chunk it missed again.
const resolveAll = async () => {
  await signer.signAll(audio).catch(() => {});
  return resolveChunkSpecs(chunks, resolveDeps);
};
await manager.loadSession({
  // ...
  chunks: await resolveAll(),
  resign: canResignAudio(audio)
    ? () => {
        signer.forget(audio);
        return resolveAll();
      }
    : undefined,
});
const artwork = await sessionArtworkUrl({ lessonId, ownAsset, findCover, resolve: signer.signOne });
```

`signAll(values)` signs many at once and leaves out anything that is not a storage ref or could not be signed. `signOne` rejects in both cases. `forget(values)` drops cached URLs so the next request signs again.

The package ships no adapter. Two examples follow; they are not part of the package.

S3 (or any S3-compatible host) with `@aws-sdk/s3-request-presigner`. Presigning needs credentials, so do this on a server you trust and call it from the app; never ship long-lived keys in the app.

```ts
import { GetObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

const s3 = new S3Client({ region: 'us-east-1' });

export const signBatch: SignBatch = (bucket, keys, ttlSeconds) =>
  Promise.all(
    keys.map(async (key) => {
      try {
        const signedUrl = await getSignedUrl(s3, new GetObjectCommand({ Bucket: bucket, Key: key }), { expiresIn: ttlSeconds });
        return { path: key, signedUrl, error: null };
      } catch (err) {
        return { path: key, signedUrl: null, error: String(err) };
      }
    }),
  );
```

Supabase Storage, from the app with the signed-in user's client. Its batch result already has the `SignedObject` shape:

```ts
export const signBatch: SignBatch = async (bucket, keys, ttlSeconds) => {
  const { data, error } = await supabase.storage.from(bucket).createSignedUrls([...keys], ttlSeconds);
  if (error) throw error;
  return data;
};
```

Check the exported `KeyValueStorage` and `PlaybackManagerDeps` types for the exact shapes.

## License

AGPL-3.0-only. Copyright Nick Prokesch.
