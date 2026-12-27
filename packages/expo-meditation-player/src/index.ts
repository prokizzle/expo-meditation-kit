import { type EventSubscription, type NativeModule, requireNativeModule } from 'expo-modules-core';
import type { PlayerMountProps, PlayerStateHandler, Subscription } from './types';

declare class MeditationPlayerNative extends NativeModule<{
  state: PlayerStateHandler;
}> {
  mount(barComponent: string, playerComponent: string): Promise<void>;
  dismiss(): void;
  open(): void;
  close(): void;
  setProgress(fraction: number): void;
}

const native = requireNativeModule<MeditationPlayerNative>('MeditationPlayer');

function wrap(sub: EventSubscription): Subscription {
  return { remove: () => sub.remove() };
}

export const MeditationPlayer = {
  mount: (props: PlayerMountProps) => native.mount(props.barComponent, props.playerComponent),
  dismiss: native.dismiss.bind(native),
  open: native.open.bind(native),
  close: native.close.bind(native),
  setProgress: native.setProgress.bind(native),
  addStateListener: (cb: PlayerStateHandler): Subscription => wrap(native.addListener('state', cb)),
};

export type { PlayerMountProps, PlayerStateHandler, Subscription };
