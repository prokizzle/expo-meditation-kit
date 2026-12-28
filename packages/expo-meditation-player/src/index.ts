import { type EventSubscription, type NativeModule, requireNativeModule } from 'expo-modules-core';
import { Platform } from 'react-native';
import type { PlayerMountProps, PlayerStateHandler, Subscription } from './types';

declare class MeditationPlayerNative extends NativeModule<{
  state: PlayerStateHandler;
}> {
  mount(barComponent: string, playerComponent: string): Promise<void>;
  dismiss(): void;
  open(): void;
  close(): void;
  setProgress(fraction: number): void;
  /** Android only: the iOS module has no such function. */
  setBottomOffset(dp: number): void;
}

const native = requireNativeModule<MeditationPlayerNative>('MeditationPlayer');

/** Android only; a no-op on iOS. Non-finite or negative values dock at the bottom (0). */
function setBottomOffset(dp: number): void {
  if (Platform.OS !== 'android') return;
  native.setBottomOffset(Number.isFinite(dp) && dp > 0 ? dp : 0);
}

function wrap(sub: EventSubscription): Subscription {
  return { remove: () => sub.remove() };
}

export const MeditationPlayer = {
  mount: (props: PlayerMountProps): Promise<void> => {
    if (props.bottomOffset !== undefined) setBottomOffset(props.bottomOffset);
    return native.mount(props.barComponent, props.playerComponent);
  },
  setBottomOffset,
  dismiss: native.dismiss.bind(native),
  open: native.open.bind(native),
  close: native.close.bind(native),
  setProgress: native.setProgress.bind(native),
  addStateListener: (cb: PlayerStateHandler): Subscription => wrap(native.addListener('state', cb)),
};

export type { PlayerMountProps, PlayerStateHandler, Subscription };
