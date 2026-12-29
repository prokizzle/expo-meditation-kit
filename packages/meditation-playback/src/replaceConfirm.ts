import { isInProgress } from './inProgress';
import type { PlaybackState } from './store';

/** The slice of the playback store shouldConfirmReplace reads. */
export interface ReplaceConfirmState {
  nowPlaying: { lessonId: string } | null;
  playbackState: PlaybackState;
}

/**
 * Whether starting `nextId` must ask first: true only when a different session is loading, ready,
 * playing or paused, since the engine plays one session at a time. Reopening the session in
 * progress, or starting one with nothing in progress, goes ahead without asking.
 */
export function shouldConfirmReplace(state: ReplaceConfirmState, nextId: string): boolean {
  const { nowPlaying, playbackState } = state;
  if (!nowPlaying || nowPlaying.lessonId === nextId) return false;
  return isInProgress(playbackState);
}
