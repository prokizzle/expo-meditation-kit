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
 *
 * `currentLessonId` also lags an in-flight load, which only assigns it after awaiting the
 * outgoing session's stop. While a load for a different lesson is outstanding, the loaded
 * session is about to be replaced, so reusing it would bind to audio that is going away.
 */
export function isLoadedSessionReusable(
  currentLessonId: string | null,
  lessonId: string,
  playbackState: PlaybackState,
  inFlightLessonId: string | null = null,
): boolean {
  if (inFlightLessonId !== null && inFlightLessonId !== lessonId) return false;
  return currentLessonId === lessonId && !TERMINAL_STATES.has(playbackState);
}
