export type PlayerStatus = 'loading' | 'ready' | 'error';

/** What the player screen shows, from the lesson fetch, chunk resolution and the session state. */
export function playerStatus(args: {
  detailFailed: boolean;
  resolving: boolean;
  hasChunks: boolean;
  hasLesson: boolean;
  playbackState: string;
  willResign: boolean;
}): PlayerStatus {
  const failed = args.playbackState === 'failed' && !args.willResign;
  if (args.detailFailed || (!args.resolving && !args.hasChunks) || failed) return 'error';
  const loading = !args.hasLesson || args.resolving || args.willResign || args.playbackState === 'loading';
  return loading ? 'loading' : 'ready';
}
