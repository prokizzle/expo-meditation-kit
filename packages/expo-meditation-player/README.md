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

## License

AGPL-3.0-only. Copyright Nick Prokesch.
