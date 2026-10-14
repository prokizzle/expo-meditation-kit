export interface ChunkSpec {
  id: string;
  url: string;
  durationMs: number;
  function: 'intro' | 'body' | 'rescue' | 'closing';
}

export interface SessionMetadata {
  title: string;
  artist: string;
  writeHealthKit?: boolean;
  /**
   * The session cover, an https or file URL. The native engine downloads and caches it for the
   * lock screen / Now Playing artwork and falls back to the app icon when it is absent or fails.
   */
  artworkUrl?: string;
  /**
   * True when this prepare resumes the session already loaded (the same chunks, re-signed after a
   * failure). The engine then keeps that session's start, so its mindful sample covers the whole
   * session. Any other prepare starts a fresh sample.
   */
  resume?: boolean;
  /**
   * The session's stable id (the app's clientSessionId). The native writer stamps it on the mindful
   * sample as its sync identifier (HealthKit) or client record id (Health Connect), so a second
   * write of the same session replaces the first instead of adding a duplicate.
   */
  sessionId?: string;
}

export interface Subscription {
  remove(): void;
}

export type ProgressHandler = (e: { fraction: number }) => void;
/**
 * 'error' carries `message`: a decode or load failure the engine could not recover from after one
 * internal retry. Builds before that contract report the same failure as 'failed'.
 */
export type NativePlaybackState =
  | 'idle'
  | 'loading'
  | 'ready'
  | 'playing'
  | 'paused'
  | 'finished'
  | 'error'
  | 'failed';

export type StateHandler = (e: { state: NativePlaybackState; message?: string }) => void;
export type FinishedHandler = (e: Record<string, never>) => void;
