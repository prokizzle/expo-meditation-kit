import type { PlaybackState } from './store';

/**
 * Whether the mini player shows. Hidden after a finish, after a failure the engine could not
 * recover from (its button could not play anything), and after End session: then the session is
 * idle with no saved position. A relaunch keeps it while there is a position to resume from.
 */
export function isMiniPlayerVisible(args: {
  nowPlaying: { lessonId: string } | null;
  playbackState: PlaybackState;
  savedProgress: number | undefined;
}): boolean {
  if (!args.nowPlaying) return false;
  if (args.playbackState === 'finished' || args.playbackState === 'failed') return false;
  if (args.playbackState === 'idle') return (args.savedProgress ?? 0) > 0;
  return true;
}

const TOGGLEABLE: ReadonlySet<PlaybackState> = new Set(['ready', 'playing', 'paused']);

/**
 * What the mini player's play button does: toggle the session the engine holds, open the player
 * when the engine holds nothing for it (the player then prepares, resumes and plays), or nothing
 * while it is still loading.
 */
export function miniPlayerToggleAction(args: {
  lessonId: string;
  loadedLessonId: string | null;
  playbackState: PlaybackState;
}): 'toggle' | 'open' | 'none' {
  if (args.loadedLessonId !== args.lessonId) return 'open';
  if (TOGGLEABLE.has(args.playbackState)) return 'toggle';
  return args.playbackState === 'loading' ? 'none' : 'open';
}
