import type { PlaybackState } from './store';

/** States in which a session holds the engine: replacing it would stop audio the listener chose. */
const IN_PROGRESS: ReadonlySet<string> = new Set<PlaybackState>(['loading', 'ready', 'playing', 'paused']);

/** True while a session is loading, ready, playing or paused. */
export function isInProgress(state: string): boolean {
  return IN_PROGRESS.has(state);
}
