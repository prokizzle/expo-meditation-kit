import type { SessionMetadata } from '@feelingmindful/meditation-audio';

/**
 * The metadata handed to the native engine with a session. A talk (SAT-130, Example) sets
 * `writeHealthKit: false`: both engines skip the mindful-minutes write on finish when it is false
 * (iOS scheduleHealthKitWrite, Android onFinished), and default to writing when it is absent, so a
 * meditation, and all of BecomingOne, is unchanged.
 */
export function sessionMetadataFor(args: { title: string; artist: string; kind?: 'talk' }): SessionMetadata {
  return {
    title: args.title,
    artist: args.artist,
    ...(args.kind === 'talk' ? { writeHealthKit: false } : {}),
  };
}
