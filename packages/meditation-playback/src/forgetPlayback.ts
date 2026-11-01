import { playbackManager } from './manager';
import { usePlaybackStore } from './store';

/**
 * Forget everything playback holds for this account: stop what is playing, clear the store, and
 * drop where each meditation was stopped. Shared by Delete my data (supabase/deletionClient.ts)
 * and Start fresh on this phone (account/becomingOneReset.ts): the data those positions belong to
 * is gone either way, so a fresh start begins every lesson anew. A failed stop is reported, never
 * thrown, and the store is cleared all the same.
 */
export async function forgetPlayback(report: (event: string, error: unknown) => void): Promise<void> {
  await playbackManager.stop().catch((err: unknown) => report('stop_playback_after_delete_failed', err));
  usePlaybackStore.getState().clear();
  usePlaybackStore.setState({ lastProgress: 0, lastProgressByLesson: {} });
}
