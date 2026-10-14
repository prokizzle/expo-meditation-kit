export type PlayerStatus = 'loading' | 'ready' | 'error';

/**
 * What the player screen shows, from the lesson fetch, chunk resolution and the session state.
 * While the manager signs a failed session's audio again it reports 'loading', so the screen
 * shows loading then, and 'failed' only once that retry is spent.
 */
export function playerStatus(args: {
  detailFailed: boolean;
  resolving: boolean;
  hasChunks: boolean;
  hasLesson: boolean;
  playbackState: string;
}): PlayerStatus {
  const failed = args.playbackState === 'failed';
  if (args.detailFailed || (!args.resolving && !args.hasChunks) || failed) return 'error';
  const loading = !args.hasLesson || args.resolving || args.playbackState === 'loading';
  return loading ? 'loading' : 'ready';
}
