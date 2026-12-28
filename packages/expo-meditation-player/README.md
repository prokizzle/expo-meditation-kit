# @prokizzle/expo-meditation-player

Native Expo module (iOS and Android) that docks a React Native mini-player bar above your tab bar and opens an expandable full player. iOS uses LNPopupController; Android uses a bottom sheet. Both hold React Native views that you register as components.

## Install

```sh
npx expo install @prokizzle/expo-meditation-player
```

There is no config plugin: the module autolinks. Requires Expo SDK 58 (^58.1.5), React Native ~0.88.2 and React ~19.3.0, and a development build.

## Usage

```ts
import { AppRegistry } from 'react-native';
import { MeditationPlayer } from '@prokizzle/expo-meditation-player';

AppRegistry.registerComponent('MiniPlayerBar', () => MiniPlayerBar);
AppRegistry.registerComponent('FullPlayer', () => FullPlayer);

await MeditationPlayer.mount({ barComponent: 'MiniPlayerBar', playerComponent: 'FullPlayer' });
MeditationPlayer.setProgress(0.25); // fraction of the session played
const sub = MeditationPlayer.addStateListener(({ state }) => console.log(state)); // 'hidden' | 'closed' | 'open'
MeditationPlayer.open();
MeditationPlayer.close();
MeditationPlayer.dismiss();
sub.remove();
```

### A bottom tab bar on Android

On Android the bar docks at the bottom of the screen, padded for the system navigation bar. If your app draws its own bottom tab bar (for example expo-router `Tabs`), the bar covers it. Pass the tab bar's full height in dp, safe-area padding included, as `bottomOffset`. The collapsed bar then sits above the tab bar, and the open player still covers the whole screen.

```ts
await MeditationPlayer.mount({ barComponent: 'MiniPlayerBar', playerComponent: 'FullPlayer', bottomOffset: 76 });
MeditationPlayer.setBottomOffset(0); // e.g. on a screen without the tab bar
```

`setBottomOffset` applies at once and to later mounts. A mount without `bottomOffset` keeps the current value. Both are no-ops on iOS, where LNPopupController docks the bar to the root view controller.

## License

AGPL-3.0-only. Copyright Nick Prokesch.
