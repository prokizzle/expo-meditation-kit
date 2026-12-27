import { isArtworkUrl } from './artworkUrl';
import type { SessionMetadata } from './engine';

/**
 * The metadata handed to the native engine with a session. A talk sets
 * `writeHealthKit: false`: both engines skip the mindful-minutes write on finish when it is false
 * (iOS scheduleHealthKitWrite, Android onFinished), and default to writing when it is absent, so a
 * meditation, and every app without talks, is unchanged.
 *
 * `artworkUrl` is the resolved session cover (https or file URL). The engines download and cache it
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
