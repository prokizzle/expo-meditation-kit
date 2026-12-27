import type { PlaybackManager } from './manager';
import type { PlaybackStore } from './store';

/**
 * Forget everything playback holds for this account: stop what is playing, clear the store, and
 * drop where each meditation was stopped. For an app's Delete my data and Start fresh: the data
 * those positions belong to is gone either way, so a fresh start begins every lesson anew. A failed
 * stop is passed to `report`, never thrown, and the store is cleared all the same.
 */
export async function forgetPlayback(
  manager: Pick<PlaybackManager, 'stop'>,
  store: Pick<PlaybackStore, 'getState' | 'setState'>,
  report: (event: string, error: unknown) => void = () => undefined,
): Promise<void> {
  await manager.stop().catch((err: unknown) => report('stop_playback_after_delete_failed', err));
  store.getState().clear();
  store.setState({ lastProgress: 0, lastProgressByLesson: {} });
}
