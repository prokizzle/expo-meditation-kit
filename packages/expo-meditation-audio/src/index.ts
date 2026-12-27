import { requireNativeModule } from 'expo-modules-core';
import type { EventSubscription, NativeModule } from 'expo-modules-core';
import type {
  ChunkSpec,
  SessionMetadata,
  Subscription,
  ProgressHandler,
  NativePlaybackState,
  StateHandler,
  FinishedHandler,
} from './types';

declare class MeditationAudioNative extends NativeModule<{
  progress: ProgressHandler;
  state: StateHandler;
  finished: FinishedHandler;
}> {
  prepare(chunks: ChunkSpec[], targetDurationMs: number, metadata: SessionMetadata): Promise<void>;
  // Activates the audio session (.playback / .spokenAudio on iOS); prepare() does not.
  play(): Promise<void>;
  pause(): void;
  stop(): Promise<void>;
  // Seek to a fraction (0..1) of the full composed session, silence gaps
  // included. No-op when the engine is not in an interactable state
  // (idle / error / etc.).
  seek(progress: number): void;
  // Requests mindful-minutes write access: HealthKit (HKMindfulSession) on iOS, Health Connect
  // (MindfulnessSessionRecord) on Android. Returns true when the user has granted (or previously
  // granted) access; false where neither store is available.
  requestHealthAuthorization(): Promise<boolean>;
  startAmbient(url: string, volume: number): Promise<void>;
  stopAmbient(): Promise<void>;
  setAmbientVolume(volume: number): void;
}

const native = requireNativeModule<MeditationAudioNative>('MeditationAudio');

function wrap(sub: EventSubscription): Subscription {
  return { remove: () => sub.remove() };
}

export const MeditationAudio = {
  prepare: native.prepare.bind(native),
  play: native.play.bind(native),
  pause: native.pause.bind(native),
  stop: native.stop.bind(native),
  seek: native.seek.bind(native),
  requestHealthAuthorization: native.requestHealthAuthorization.bind(native),
  startAmbient: native.startAmbient.bind(native),
  stopAmbient: native.stopAmbient.bind(native),
  setAmbientVolume: native.setAmbientVolume.bind(native),
  addProgressListener: (cb: ProgressHandler): Subscription =>
    wrap(native.addListener('progress', cb)),
  addStateListener: (cb: StateHandler): Subscription => wrap(native.addListener('state', cb)),
  addFinishedListener: (cb: FinishedHandler): Subscription =>
    wrap(native.addListener('finished', cb)),
};

export type {
  ChunkSpec,
  SessionMetadata,
  Subscription,
  ProgressHandler,
  NativePlaybackState,
  StateHandler,
  FinishedHandler,
};
