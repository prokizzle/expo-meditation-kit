// The native audio engine the manager drives, as an interface. @prokizzle/expo-meditation-audio's
// module satisfies it (the app adapts its HealthKit request to `requestHealthAuthorization`); the
// wire types below match that module's, so the library needs no native dependency of its own.
import type { ChunkFunction } from '@prokizzle/meditation-catalog';

export interface ChunkSpec {
  id: string;
  url: string;
  durationMs: number;
  function: ChunkFunction;
}

export interface SessionMetadata {
  title: string;
  artist: string;
  /** False skips the mindful-minutes write at a natural finish (a talk). Absent writes it. */
  writeHealthKit?: boolean;
  /** The session cover, an https or file URL, for the lock screen; absent shows the app icon. */
  artworkUrl?: string;
  /** True when this prepare resumes the session already loaded: native keeps its session start. */
  resume?: boolean;
  /** The session's stable id, stamped on the mindful sample so a rewrite never duplicates it. */
  sessionId?: string;
}

export interface Subscription {
  remove(): void;
}

/**
 * 'error' carries `message`: a decode or load failure the engine could not recover from after one
 * internal retry. Builds before that contract report the same failure as 'failed'.
 */
export type NativePlaybackState = 'idle' | 'loading' | 'ready' | 'playing' | 'paused' | 'finished' | 'error' | 'failed';

export type StateHandler = (e: { state: NativePlaybackState; message?: string }) => void;
export type ProgressHandler = (e: { fraction: number }) => void;

/** Native engine: exactly the methods the manager calls. */
export interface AudioEngine {
  prepare(chunks: ChunkSpec[], targetDurationMs: number, metadata: SessionMetadata): Promise<void>;
  play(): Promise<void>;
  pause(): void;
  stop(): Promise<void>;
  /** Seeks to a fraction (0..1) of the whole composed session, silence included. */
  seek(fraction: number): void;
  startAmbient(url: string, volume: number): Promise<void>;
  stopAmbient(): Promise<void>;
  setAmbientVolume(volume: number): void;
  addStateListener(cb: StateHandler): Subscription;
  addProgressListener(cb: ProgressHandler): Subscription;
  addFinishedListener(cb: () => void): Subscription;
  /** Asks for mindful-minutes write access (HealthKit, Health Connect); true when granted. */
  requestHealthAuthorization(): Promise<boolean>;
  /** A JS-callable mindful-session write, in builds whose native module has one. */
  writeMindfulSession?(startMs: number, endMs: number, id: string): Promise<unknown>;
}
