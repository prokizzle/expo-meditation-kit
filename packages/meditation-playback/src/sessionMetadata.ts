import type { SessionMetadata } from '@feelingmindful/meditation-audio';
import { isArtworkUrl } from './artworkUrl';

/**
 * The metadata handed to the native engine with a session. A talk (SAT-130, Example) sets
 * `writeHealthKit: false`: both engines skip the mindful-minutes write on finish when it is false
 * (iOS scheduleHealthKitWrite, Android onFinished), and default to writing when it is absent, so a
 * meditation, and all of BecomingOne, is unchanged.
 *
 * `artworkUrl` is the signed session cover (https or file URL). The engines download and cache it
 * for the lock screen and fall back to the app icon when it is absent or fails to load.
 */
export function sessionMetadataFor(args: {
  title: string;
  artist: string;
  kind?: 'talk';
  artworkUrl?: string;
}): SessionMetadata {
  return {
    title: args.title,
    artist: args.artist,
    ...(args.kind === 'talk' ? { writeHealthKit: false } : {}),
    ...(isArtworkUrl(args.artworkUrl) ? { artworkUrl: args.artworkUrl } : {}),
  };
}
