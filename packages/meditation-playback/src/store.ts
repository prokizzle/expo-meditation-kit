// Playback store: written by the playback manager, read by surfaces.
//
// Persistence: `nowPlaying` + `lastProgress` survive launches via the injected storage, so the
// Continue row + MiniPlayer can show "resume at 5:32" without re-loading audio. Live session state
// (playbackState / isPlaying / progress / ambient*) stays in-memory: a returning user shouldn't see
// a stale "is playing" pill or a frozen live progress bar before the engine is loaded.
import type { KeyValueStorage } from '@prokizzle/meditation-health';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { migratePlaybackState } from './utils/migratePlaybackState';

export type PlaybackState = 'idle' | 'loading' | 'ready' | 'playing' | 'paused' | 'finished' | 'failed';

export interface NowPlayingSnapshot {
  lessonId: string;
  title: string;
  meta: string;
  /** An app-defined artwork key (a cover palette, an asset name), or null for the app's default. */
  coverKey: string | null;
  totalSeconds: number;
  /** Client-generated, stable for one session; the idempotency key a session log can use so a
   *  re-fired finish callback can't double-count. */
  clientSessionId: string;
  /** Set only for a talk: a finished talk is not a meditation and opens no reflection. */
  kind?: 'talk';
  /**
   * The session length chosen for this session, in minutes; unset plays as recorded. The mini
   * player reopens the player at it, so a reopen never changes the length.
   */
  sessionMinutes?: number;
}

export interface PlaybackStoreState {
  hasHydrated: boolean;
  nowPlaying: NowPlayingSnapshot | null;
  playbackState: PlaybackState;
  isPlaying: boolean;
  progress: number;
  lastProgress: number;
  lastProgressByLesson: Record<string, number>;
  ambientAvailable: boolean;
  ambientOn: boolean;
  setHasHydrated: (next: boolean) => void;
  setNowPlaying: (snapshot: NowPlayingSnapshot) => void;
  clear: () => void;
}

/** The storage key the store persists under unless the app names its own. */
export const DEFAULT_PLAYBACK_STORE_KEY = 'meditation-playback';
/** Version of the persisted slice; an older slot runs through migratePlaybackState. */
export const PLAYBACK_STORE_VERSION = 5;

export interface PlaybackStoreOptions {
  /** Storage key; defaults to DEFAULT_PLAYBACK_STORE_KEY. Give each app on a device its own. */
  key?: string;
}

/**
 * The playback store, persisted to `storage`. A slot that is missing, corrupt or unreadable
 * hydrates as an empty store: it never throws at startup.
 */
export function createPlaybackStore(storage: KeyValueStorage, options: PlaybackStoreOptions = {}) {
  const store = create<PlaybackStoreState>()(
    persist(
      (set) => ({
        hasHydrated: false,
        nowPlaying: null,
        playbackState: 'idle',
        isPlaying: false,
        progress: 0,
        lastProgress: 0,
        lastProgressByLesson: {},
        ambientAvailable: false,
        ambientOn: false,
        setHasHydrated: (hasHydrated) => set({ hasHydrated }),
        setNowPlaying: (snapshot) => set({ nowPlaying: snapshot }),
        clear: () =>
          set({
            nowPlaying: null,
            playbackState: 'idle',
            isPlaying: false,
            progress: 0,
            lastProgress: 0,
            lastProgressByLesson: {},
            ambientAvailable: false,
            ambientOn: false,
          }),
      }),
      {
        name: options.key ?? DEFAULT_PLAYBACK_STORE_KEY,
        version: PLAYBACK_STORE_VERSION,
        storage: createJSONStorage(() => storage),
        onRehydrateStorage: () => (state) => {
          if (state) {
            state.setHasHydrated(true);
          } else {
            store.setState({ hasHydrated: true });
          }
        },
        migrate: migratePlaybackState,
        partialize: (state) => ({
          nowPlaying: state.nowPlaying,
          lastProgress: state.lastProgress,
          lastProgressByLesson: state.lastProgressByLesson,
        }),
      },
    ),
  );
  return store;
}

export type PlaybackStore = ReturnType<typeof createPlaybackStore>;

// Re-export pure helpers so callers that import them from the store keep working.
export {
  clampProgress,
  formatClock,
  remainingLabel,
  migrateNowPlaying,
  migrateLastProgressByLesson,
  migratePlaybackState,
} from './utils';
