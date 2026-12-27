// Registers the two React roots the native player hosts: the docked mini-player bar and the
// full player it expands into.
import { AppRegistry } from 'react-native';
import { MiniPlayerBar } from './MiniPlayerBar';
import { FullPlayer } from './FullPlayer';
import { PLAYER_BAR_COMPONENT, PLAYER_VIEW_COMPONENT } from './playerViewNames';

AppRegistry.registerComponent(PLAYER_BAR_COMPONENT, () => MiniPlayerBar);
AppRegistry.registerComponent(PLAYER_VIEW_COMPONENT, () => FullPlayer);
