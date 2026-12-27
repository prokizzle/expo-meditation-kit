// Versioned migration for the persisted nowPlaying snapshot.
// Drops malformed values rather than throwing so an old/corrupt slot
// degrades gracefully into "no session" instead of crashing on launch.
//
// coverKey is an app-defined artwork key. Anything but a string (an old
// slot's coverKind, which named a palette of one app, or a corrupt value)
// reads as null, and the app shows its default artwork.

import type { NowPlayingSnapshot } from '../store';

function safeCoverKey(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

export function migrateNowPlaying(value: unknown): NowPlayingSnapshot | null {
  if (!value || typeof value !== 'object') return null;
  const snapshot = value as Partial<NowPlayingSnapshot>;
  if (
    typeof snapshot.lessonId !== 'string' ||
    typeof snapshot.title !== 'string' ||
    typeof snapshot.meta !== 'string'
  ) {
    return null;
  }
  return {
    lessonId: snapshot.lessonId,
    title: snapshot.title,
    meta: snapshot.meta,
    coverKey: safeCoverKey(snapshot.coverKey),
    totalSeconds:
      typeof snapshot.totalSeconds === 'number' && Number.isFinite(snapshot.totalSeconds)
        ? snapshot.totalSeconds
        : 0,
    // Deterministic backfill — no randomness in a pure migrator. Keep an
    // existing id, else empty. The manager generates a fresh id at load.
    clientSessionId: typeof snapshot.clientSessionId === 'string' ? snapshot.clientSessionId : '',
    // A talk stays a talk across a relaunch; anything else is a meditation, as before.
    ...(snapshot.kind === 'talk' ? { kind: 'talk' as const } : {}),
  };
}
