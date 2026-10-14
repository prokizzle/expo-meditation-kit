import type { PlaybackState } from './store';

const PASS_THROUGH: ReadonlySet<string> = new Set(['idle', 'loading', 'ready', 'playing', 'paused', 'finished']);
const FAILURES: ReadonlySet<string> = new Set(['error', 'failed']);

/**
 * The store's state for a native `state` event, or null for a state this bundle does not know.
 * The engines report a decode or load failure (after their own retry) as 'error'; builds before
 * that contract said 'failed', and an OTA bundle runs on both, so either reads as failed. An
 * unknown state is ignored rather than read as a failure: a newer native build may add a benign
 * one ('buffering'), and treating it as failed would tear down and re-prepare a healthy session.
 */
export function toPlaybackState(wire: string): PlaybackState | null {
  if (FAILURES.has(wire)) return 'failed';
  return PASS_THROUGH.has(wire) ? (wire as PlaybackState) : null;
}

const FALLBACK_MESSAGE = 'Native playback failed';

/** The message reported to Sentry for a native failure: the engine's own, or a fixed one. */
export function nativeFailureMessage(message: string | undefined): string {
  return message?.trim() ? message : FALLBACK_MESSAGE;
}
