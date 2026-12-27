// The playback manager's public surface: what an app calls, and what it passes to load a session.
import type { ChunkSpec, SessionMetadata } from './engine';
import type { NowPlayingSnapshot } from './store';

/**
 * Told when a session finishes on its own: the finished lesson, and that session's own snapshot
 * (null when the engine holds no session), never the store's nowPlaying, which may already name
 * the next session.
 */
export type FinishedListener = (lessonId: string | null, session: NowPlayingSnapshot | null) => void;

export interface LoadSessionArgs {
  lessonId: string;
  // The route passes a snapshot WITHOUT a clientSessionId — the manager
  // mints a stable one here at load so every loaded session is idempotent
  // and the caller stays unchanged.
  snapshot: Omit<NowPlayingSnapshot, 'clientSessionId'>;
  chunks: readonly ChunkSpec[];
  targetDurationMs: number;
  metadata: SessionMetadata;
  /**
   * Start playing as soon as the session is prepared. Applies only to a fresh prepare: a
   * re-bind of the session already loaded (the player reopened from the mini player) keeps
   * its play/pause state.
   */
  autoplay?: boolean;
  /**
   * Signs the session's audio again and returns fresh chunks. Given only when the
   * audio is signed per session. On a failure the manager calls it once per session, prepares
   * again and resumes at the prior position, playing if it was playing.
   */
  resign?: () => Promise<readonly ChunkSpec[]>;
}

/** A new length for the session already loaded. */
export interface RetargetArgs {
  lessonId: string;
  targetDurationMs: number;
  /** The snapshot's new length, for the scrubber and the mini player. */
  totalSeconds: number;
  /** The chosen length; omitted plays as recorded. */
  sessionMinutes?: number;
}

/** The session manager. One per app process: it holds the audio engine's listeners. */
export interface PlaybackManager {
  loadSession(args: LoadSessionArgs): Promise<void>;
  retargetSession(args: RetargetArgs): Promise<void>;
  play(): Promise<void>;
  pause(): void;
  toggle(): Promise<void>;
  seek(fraction: number): void;
  stop(): Promise<void>;
  loadedChunks(lessonId: string): readonly ChunkSpec[] | undefined;
  setAmbientUrl(url: string | null): void;
  ambientToggle(volume?: number): Promise<void>;
  getAmbientVolume(): number;
  setAmbientVolume(volume: number): void;
  requestHealthAuthorization(): Promise<boolean>;
  readonly currentLesson: string | null;
  addFinishedListener(cb: FinishedListener): () => void;
}
