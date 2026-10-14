import { parseCatalogAudioRef } from '../supabase/catalogAudio';

/**
 * Whether a session's audio can be signed again after a failure (SAT-126): only audio signed per
 * session (private catalog refs). A signed URL can expire mid-session (iOS fetches each chunk only
 * when it is about to play) or be refused; signing again mints a new URL, which also misses any
 * error body iOS cached under the old one. The manager does it once per session, so a real outage
 * still shows the error.
 */
export function canResignAudio(audioValues: readonly string[]): boolean {
  return audioValues.some(value => parseCatalogAudioRef(value) !== null);
}
