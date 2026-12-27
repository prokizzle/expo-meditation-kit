# @prokizzle/meditation-health

The JavaScript side of mindful-minutes logging, plus the Expo config plugin that declares HealthKit (iOS) and Health Connect (Android). The native writers live in `@prokizzle/expo-meditation-audio`.

## Install

```sh
npx expo install @prokizzle/meditation-health
```

Add the config plugin to `app.json`. It adds the HealthKit entitlement and usage strings on iOS, and the Health Connect declarations on Android. Applying it twice changes nothing.

```json
{
  "expo": {
    "plugins": [
      ["@prokizzle/meditation-health", { "healthUpdateUsageDescription": "Logs your meditation time as Mindful Minutes." }]
    ]
  }
}
```

Both options are optional: `healthUpdateUsageDescription` and `healthShareUsageDescription`.

## Usage

```ts
import { createHealthPrompt } from '@prokizzle/meditation-health';

const health = createHealthPrompt({
  storage: { getItem, setItem, removeItem }, // your key-value store
  request: () => MeditationAudio.requestHealthAuthorization(),
  isActive: () => AppState.currentState === 'active',
  onceActive: (cb) => {
    /* call cb the next time the app is active */
  },
});

await health.afterSessionFinished(null, { id, startMs, endMs }); // asks once, after a meditation
await health.request(); // an explicit "Connect" button: always asks
```

## License

AGPL-3.0-only. Copyright Nick Prokesch.
