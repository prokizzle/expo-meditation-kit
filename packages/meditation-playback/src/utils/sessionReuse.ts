import type { PlaybackState } from '../store';

/** States after which the native engine holds nothing it can resume, only something to re-prepare. */
const TERMINAL_STATES: ReadonlySet<PlaybackState> = new Set(['finished', 'failed']);

/**
 * Whether a loadSession call for `lessonId` can bind to the session already loaded instead of
 * preparing again.
 *
 * `currentLessonId` deliberately survives a natural finish and a native playback error, so a
 * lesson-id match alone is not enough: after either, the engine cannot recover through play(),
 * and replaying or retrying the same lesson has to prepare it again.
 */
export function isLoadedSessionReusable(
  currentLessonId: string | null,
  lessonId: string,
  playbackState: PlaybackState,
): boolean {
  return currentLessonId === lessonId && !TERMINAL_STATES.has(playbackState);
}
