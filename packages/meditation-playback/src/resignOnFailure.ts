import { parseCatalogAudioRef } from '../supabase/catalogAudio';

/**
 * Whether a failed session should re-sign its audio and prepare again (SAT-126 PR 2).
 *
 * A signed URL can expire mid-session (iOS fetches each chunk only when it is about to play) or be
 * refused. Signing again mints a new URL, which also misses any error body iOS cached under the
 * old one. Only once per opened lesson, so a real outage still shows the error.
 */
export function shouldResignAfterFailure(args: {
  playbackState: string | undefined;
  alreadyRetried: boolean;
  audioValues: readonly string[];
}): boolean {
  return (
    args.playbackState === 'failed' &&
    !args.alreadyRetried &&
    args.audioValues.some(value => parseCatalogAudioRef(value) !== null)
  );
}
